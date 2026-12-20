from langgraph.graph import StateGraph, END
from langgraph.checkpoint.memory import MemorySaver
from app.agents.state import AgentState
from app.agents.nodes.planner import planner_node
from app.agents.nodes.retriever import retrieve_node
from app.agents.nodes.responder import generate_node


# 1. Initialize the State Graph
workflow = StateGraph(AgentState)


# 2. Define the Nodes
workflow.add_node("planner", planner_node)
workflow.add_node("retriever", retrieve_node)
workflow.add_node("responder", generate_node)

# 3. Define the Edges & Routing Logic
def route_planner(state: AgentState):
    """
    Routes the workflow based on the planner's decision.
    """
    if state["current_query"] in ["CONVERSATIONAL", "FILES_INQUIRY"]:
        return "responder"
    return "retriever"

workflow.set_entry_point("planner")


# Conditional Edge: Planner -> Router -> (Retriever OR Responder)
workflow.add_conditional_edges(
    "planner",
    route_planner,
    {
        "retriever": "retriever",
        "responder": "responder"
    }
)


workflow.add_edge("retriever", "responder")
workflow.add_edge("responder", END)


# --- MEMORY ---
# MemorySaver lets the agent remember conversations per 'thread_id'. The stock
# saver keeps every checkpoint of every thread forever, which slowly grows RAM
# until a 512 MB instance is killed. This one keeps only the most recently
# active MAX_MEMORY_THREADS conversations and drops the oldest.
import os
import threading
from collections import OrderedDict

MAX_MEMORY_THREADS = int(os.getenv("MAX_MEMORY_THREADS", "100"))


class BoundedMemorySaver(MemorySaver):
    def __init__(self, max_threads: int = MAX_MEMORY_THREADS):
        super().__init__()
        self._max_threads = max_threads
        self._lru: "OrderedDict[str, None]" = OrderedDict()
        self._lru_lock = threading.Lock()

    def put(self, config, checkpoint, metadata, new_versions):
        result = super().put(config, checkpoint, metadata, new_versions)
        thread_id = str(config["configurable"]["thread_id"])
        evict = []
        with self._lru_lock:
            self._lru[thread_id] = None
            self._lru.move_to_end(thread_id)
            while len(self._lru) > self._max_threads:
                evict.append(self._lru.popitem(last=False)[0])
        for old in evict:
            try:
                self.delete_thread(old)
            except Exception:
                pass
        return result


checkpointer = BoundedMemorySaver()


# 4. Compile the Graph with Memory
rag_agent = workflow.compile(checkpointer=checkpointer)


