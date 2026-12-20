import React, { useState, useEffect, useRef } from 'react';
import { CodeBlock } from '@/components/ui/code-block';
import MarkdownRenderer from './MarkdownRenderer';
import AiWorkflowGraph from './AiWorkflowGraph';
import { API_BASE_URL } from '@/config';

interface RagChatbotPageProps {
  onBack: () => void;
}

interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  thought_process?: string[];
  sources?: string[];
  status?: string;
  isGuardrailBlocked?: boolean;
  codeSnippet?: string;
  codeLanguage?: string;
}

interface DocumentItem {
  filename: string;
  chunksCount?: number;
  pointsIndexed?: number;
  preview?: string;
}

interface Thread {
  id: string;
  title: string;
  createdAt: string;
  messages: Message[];
  activeDocuments?: DocumentItem[];
}

const BACKEND_URL = API_BASE_URL;

const PERSONAS = [
  { id: 'Enterprise Architect', label: 'Enterprise Architect', desc: 'High-level systems, low-latency, and distributed architecture' },
  { id: 'Security Auditor', label: 'Security Auditor', desc: 'Zero-trust guardrails, threat modeling, and injection defense' },
  { id: 'Technical Researcher', label: 'Technical Researcher', desc: 'In-depth algorithms, math formulations, and citations' },
  { id: 'Code Specialist', label: 'Code Specialist', desc: 'Concise implementation code, edge cases, and benchmarks' },
];

const STARTER_PROMPTS = [
  {
    title: 'LangGraph Reasoning Graph',
    desc: 'How does LangGraph cyclic planning coordinate retrieval and response?',
    query: 'How does the LangGraph StateGraph agent loop manage routing, cycle detection, and memory persistence in this architecture?',
  },
  {
    title: 'Zero-Trust NeMo Guardrails',
    desc: 'Explain how NeMo Guardrails prevents prompt injections & jailbreaks.',
    query: 'Explain the 2-tier security model: sub-millisecond regex scanning and NVIDIA NeMo Guardrails Colang flows before search execution.',
  },
  {
    title: 'HNSW & FlashRank Rerank',
    desc: 'What is HNSW vector indexing and why is FlashRank reranking used?',
    query: 'Explain HNSW indexing in pgvector and why two-stage FlashRank cross-encoder reranking is required for high precision.',
  },
  {
    title: 'Dual Embeddings Strategy',
    desc: 'Compare dense 3072-dim embeddings vs local bge-small ONNX.',
    query: 'How does the system leverage Gemini 3072-dim dense embeddings alongside local 384-dim bge-small-en-v1.5 failover?',
  },
];

export const RagChatbotPage: React.FC<RagChatbotPageProps> = ({ onBack }) => {
  // Navigation & Mode
  const [activeTab, setActiveTab] = useState<'rag' | 'code'>('rag');
  const [showSettings, setShowSettings] = useState(false);
  const [showGraphModal, setShowGraphModal] = useState(false);

  // Sidebar Toggle & Responsive State (default closed on mobile/tablet)
  const [isSidebarOpen, setIsSidebarOpen] = useState(() => {
    if (typeof window !== 'undefined') {
      return window.innerWidth >= 1024;
    }
    return false;
  });

  // Settings State
  const [persona, setPersona] = useState('Enterprise Architect');
  const [systemPrompt, setSystemPrompt] = useState('');
  const [temperature, setTemperature] = useState(0.1);
  const [topK, setTopK] = useState(5);
  const [customParamsEnabled, setCustomParamsEnabled] = useState(false);

  // Code Studio Mode State
  const [codeEngine, setCodeEngine] = useState<'groq' | 'gemini'>('groq');
  const [codeLanguage, setCodeLanguage] = useState('python');
  const [codeContext, setCodeContext] = useState('');
  const [showCodeContextInput, setShowCodeContextInput] = useState(false);

  // Thread & Conversation Management (with localStorage persistence)
  const [threads, setThreads] = useState<Thread[]>(() => {
    try {
      const saved = localStorage.getItem('cognivault_threads');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (e) {}
    const initialId = `session_${Date.now()}`;
    return [
      {
        id: initialId,
        title: 'Initial RAG Session',
        createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        messages: [],
        activeDocuments: [],
      },
    ];
  });

  const [activeThreadId, setActiveThreadId] = useState<string>(() => {
    try {
      const savedActive = localStorage.getItem('cognivault_active_thread');
      if (savedActive) return savedActive;
    } catch (e) {}
    return threads[0]?.id || 'session_1';
  });

  // Save threads & activeThreadId to localStorage
  useEffect(() => {
    try {
      localStorage.setItem('cognivault_threads', JSON.stringify(threads));
    } catch (e) {}
  }, [threads]);

  useEffect(() => {
    try {
      localStorage.setItem('cognivault_active_thread', activeThreadId);
    } catch (e) {}
  }, [activeThreadId]);

  // Sync active session documents from backend database
  useEffect(() => {
    if (!activeThreadId) return;
    const fetchSessionDocs = async () => {
      try {
        const res = await fetch(`${BACKEND_URL}/session/${encodeURIComponent(activeThreadId)}/documents`);
        if (res.ok) {
          const data = await res.json();
          if (data.documents && Array.isArray(data.documents) && data.documents.length > 0) {
            const backendDocs: DocumentItem[] = data.documents.map((d: any) => ({
              filename: d.filename,
              chunksCount: d.chunks_count || d.chunksCount || 1,
              pointsIndexed: d.points_indexed || d.pointsIndexed || 1,
              preview: d.preview || '',
            }));
            setThreads((prev) =>
              prev.map((t) =>
                t.id === activeThreadId
                  ? { ...t, activeDocuments: backendDocs }
                  : t
              )
            );
          }
        }
      } catch (err) {
        // Fallback gracefully to client state if backend unreachable
      }
    };
    fetchSessionDocs();
  }, [activeThreadId]);

  // Input & Upload State
  const [inputQuery, setInputQuery] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [uploadFeedback, setUploadFeedback] = useState<string | null>(null);

  // UI Expanded States
  const [expandedThoughts, setExpandedThoughts] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const activeThread = threads.find((t) => t.id === activeThreadId) || threads[0];

  // Responsive Sidebar Initialization
  useEffect(() => {
    const handleResize = () => {
      if (window.innerWidth < 1024) {
        setIsSidebarOpen(false);
      } else {
        setIsSidebarOpen(true);
      }
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Auto-scroll to bottom of messages
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeThread?.messages, isLoading]);

  // Create New Thread
  const handleNewThread = () => {
    const newId = `session_${Date.now()}`;
    const newThread: Thread = {
      id: newId,
      title: `Session ${threads.length + 1}`,
      createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      messages: [],
      activeDocuments: [],
    };
    setThreads([newThread, ...threads]);
    setActiveThreadId(newId);
    setInputQuery('');
    setUploadFeedback(null);
    if (window.innerWidth < 1024) {
      setIsSidebarOpen(false);
    }
  };

  // Max documents allowed per session
  const MAX_SESSION_FILES = 3;

  // Handle Multi-file Document Upload via POST /upload
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFiles = Array.from(e.target.files || []);
    if (selectedFiles.length === 0) return;

    const currentDocs = activeThread.activeDocuments || [];
    if (currentDocs.length + selectedFiles.length > MAX_SESSION_FILES) {
      setUploadFeedback(
        `Session limit reached: Maximum ${MAX_SESSION_FILES} documents per chat. You already have ${currentDocs.length}.`
      );
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    setUploadingFile(true);
    setUploadFeedback(`Scanning ${selectedFiles.length} file(s) with NeMo Guardrails, SQL & Script scanners...`);

    const formData = new FormData();
    for (const file of selectedFiles) {
      formData.append('files', file);
    }
    // Capture the chat this upload belongs to, in case the user switches chats while it runs.
    const uploadThreadId = activeThreadId;
    formData.append('session_id', uploadThreadId);

    try {
      // Background upload: the server answers at once with a job id and indexes the
      // files on its own; we poll for the result. A single long request would be cut
      // off by the proxy (~100 s) on slow free-tier CPUs and surface as a CORS error.
      const res = await fetch(`${BACKEND_URL}/upload/async`, {
        method: 'POST',
        body: formData,
      });
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        throw new Error(err?.detail || `Upload failed with status ${res.status}`);
      }
      let job = await res.json();

      const started = Date.now();
      let failedPolls = 0;
      while (job.status !== 'done') {
        if (Date.now() - started > 15 * 60 * 1000) {
          throw new Error('Indexing is taking unusually long. Please try again.');
        }
        await new Promise((r) => setTimeout(r, 2500));
        const files = (job.files || []) as { filename: string; status?: string }[];
        const doneCount = files.filter((f) => f.status !== 'queued' && f.status !== 'processing').length;
        setUploadFeedback(`Indexing ${files.length} file(s)… ${doneCount}/${files.length} done`);
        try {
          const pr = await fetch(`${BACKEND_URL}/upload/jobs/${job.job_id}`);
          if (pr.status === 404) throw new Error('The server restarted while indexing. Please upload again.');
          if (!pr.ok) throw new Error(`status ${pr.status}`);
          job = await pr.json();
          failedPolls = 0;
        } catch (pollErr) {
          // Tolerate brief network blips; give up after ~30 s of consecutive failures.
          if ((pollErr as Error).message.startsWith('The server restarted') || ++failedPolls > 12) {
            throw pollErr;
          }
        }
      }

      const data = job.result || {};

      if (data.success) {
        const newDocs: DocumentItem[] = [];
        if (data.files && Array.isArray(data.files)) {
          for (const f of data.files) {
            if (f.success) {
              newDocs.push({
                filename: f.filename,
                chunksCount: f.chunks_count,
                pointsIndexed: f.points_indexed,
                preview: f.preview,
              });
            }
          }
        } else if (data.filename) {
          newDocs.push({
            filename: data.filename,
            chunksCount: data.chunks_count,
            pointsIndexed: data.points_indexed,
            preview: data.preview,
          });
        }

        setThreads((prev) =>
          prev.map((t) => {
            if (t.id === uploadThreadId) {
              const existing = t.activeDocuments || [];
              const combined = [...existing];
              for (const nd of newDocs) {
                const idx = combined.findIndex((d) => d.filename === nd.filename);
                if (idx >= 0) {
                  combined[idx] = nd;
                } else {
                  combined.push(nd);
                }
              }
              return { ...t, activeDocuments: combined.slice(0, MAX_SESSION_FILES) };
            }
            return t;
          })
        );

        setUploadFeedback(
          data.message || `Indexed ${newDocs.length} file(s) into chat context (${data.chunks_count || 1} chunks).`
        );
        setTimeout(() => setUploadFeedback(null), 6000);
      } else {
        setUploadFeedback(`Blocked: ${data.reason || data.message || 'File failed security checks.'}`);
      }
    } catch (err) {
      setUploadFeedback(`Upload error: ${(err as Error).message}`);
    } finally {
      setUploadingFile(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  // Remove a Single Document from Session
  const handleRemoveDocument = async (filename: string) => {
    setThreads((prev) =>
      prev.map((t) =>
        t.id === activeThreadId
          ? {
              ...t,
              activeDocuments: (t.activeDocuments || []).filter((d) => d.filename !== filename),
            }
          : t
      )
    );

    try {
      await fetch(
        `${BACKEND_URL}/session/${encodeURIComponent(activeThreadId)}/documents/${encodeURIComponent(filename)}`,
        { method: 'DELETE' }
      );
    } catch (err) {
      console.warn('Failed to delete document from backend:', err);
    }
  };

  // Clear All Documents from Session
  const handleClearAllDocuments = async () => {
    setThreads((prev) =>
      prev.map((t) =>
        t.id === activeThreadId ? { ...t, activeDocuments: [] } : t
      )
    );

    try {
      await fetch(
        `${BACKEND_URL}/session/${encodeURIComponent(activeThreadId)}/documents`,
        { method: 'DELETE' }
      );
    } catch (err) {
      console.warn('Failed to clear documents from backend:', err);
    }
  };

  // Send Query (RAG or Code Assist)
  const handleSendMessage = async (customQuery?: string) => {
    const queryText = (customQuery || inputQuery).trim();
    if (!queryText || isLoading) return;

    const userMessage: Message = {
      id: `user_${Date.now()}`,
      role: 'user',
      content: queryText,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    setThreads((prev) =>
      prev.map((t) =>
        t.id === activeThreadId
          ? {
              ...t,
              title: t.messages.length === 0 ? queryText.slice(0, 32) + '...' : t.title,
              messages: [...t.messages, userMessage],
            }
          : t
      )
    );

    setInputQuery('');
    setIsLoading(true);

    try {
      if (activeTab === 'code') {
        const res = await fetch(`${BACKEND_URL}/code/assist`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            prompt: queryText,
            code: codeContext || undefined,
            language: codeLanguage,
            engine: codeEngine,
          }),
        });

        if (!res.ok) throw new Error(`Code Assist failed: ${res.statusText}`);
        const data = await res.json();

        const assistantMessage: Message = {
          id: `asst_${Date.now()}`,
          role: 'assistant',
          content: data.answer,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          codeSnippet: data.code || undefined,
          codeLanguage: data.language || codeLanguage,
          thought_process: [
            `Engine: ${data.engine.toUpperCase()} LPU`,
            `Language: ${data.language}`,
            'Runnable AST extracted & validated',
          ],
          status: 'Code Generated',
        };

        setThreads((prev) =>
          prev.map((t) =>
            t.id === activeThreadId
              ? { ...t, messages: [...t.messages, assistantMessage] }
              : t
          )
        );
      } else {
        const activeDocs = activeThread.activeDocuments || [];
        const filenames = activeDocs.map((d) => d.filename);

        const res = await fetch(`${BACKEND_URL}/query`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            q: queryText,
            thread_id: activeThreadId,
            persona,
            system_prompt: customParamsEnabled && systemPrompt ? systemPrompt : undefined,
            temperature: customParamsEnabled ? temperature : 0.1,
            top_k: customParamsEnabled ? topK : 5,
            filenames: filenames.length > 0 ? filenames : undefined,
          }),
        });

        if (!res.ok) throw new Error(`RAG Query failed: ${res.statusText}`);
        const data = await res.json();

        const isBlocked = data.status?.toLowerCase().includes('blocked');

        const assistantMessage: Message = {
          id: `asst_${Date.now()}`,
          role: 'assistant',
          content: data.answer || 'No response synthesized.',
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          thought_process: data.thought_process || [],
          sources: data.sources || [],
          status: data.status || 'Complete',
          isGuardrailBlocked: isBlocked,
        };

        setThreads((prev) =>
          prev.map((t) =>
            t.id === activeThreadId
              ? { ...t, messages: [...t.messages, assistantMessage] }
              : t
          )
        );
      }
    } catch (err) {
      const errorMessage: Message = {
        id: `err_${Date.now()}`,
        role: 'assistant',
        content: `Error connecting to backend: ${(err as Error).message}. Please ensure the FastAPI server is running on ${BACKEND_URL}.`,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        status: 'Connection Error',
      };
      setThreads((prev) =>
        prev.map((t) =>
          t.id === activeThreadId
            ? { ...t, messages: [...t.messages, errorMessage] }
            : t
        )
      );
    } finally {
      setIsLoading(false);
    }
  };

  const copyToClipboard = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const toggleThoughts = (id: string) => {
    setExpandedThoughts((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div className="flex h-[100dvh] min-h-[100dvh] w-full bg-[#0a0a0d] text-neutral-200 overflow-hidden font-sans antialiased relative">
      {/* -------------------- MOBILE BACKDROP OVERLAY -------------------- */}
      {isSidebarOpen && (
        <div
          onClick={() => setIsSidebarOpen(false)}
          className="fixed inset-0 bg-black/75 backdrop-blur-sm z-30 lg:hidden transition-opacity"
        />
      )}

      {/* -------------------- LEFT SIDEBAR (COLLAPSIBLE & RESPONSIVE) -------------------- */}
      <aside
        className={`bg-[#121217] border-r border-neutral-800 flex flex-col justify-between shrink-0 z-40 transition-all duration-300 ease-in-out ${
          isSidebarOpen
            ? 'fixed inset-y-0 left-0 w-[85vw] max-w-[320px] sm:w-80 translate-x-0 shadow-2xl lg:static lg:shadow-none'
            : 'fixed inset-y-0 left-0 w-[85vw] max-w-[320px] sm:w-80 -translate-x-full lg:w-0 lg:translate-x-0 lg:p-0 lg:overflow-hidden lg:border-r-0 lg:opacity-0'
        }`}
      >
        {/* Top Header / Branding */}
        <div className="p-3.5 sm:p-4 border-b border-neutral-800/80 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              onClick={onBack}
              className="px-2.5 py-1.5 rounded-lg bg-neutral-800/80 hover:bg-neutral-700 text-neutral-300 hover:text-white transition-colors cursor-pointer text-xs font-mono shrink-0 flex items-center gap-1"
              title="Return to Landing Page"
            >
              <span>← Back</span>
            </button>
            <h2 className="text-base font-bold tracking-wide text-neutral-100 dancing-script truncate">
              Cognivault Studio
            </h2>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={handleNewThread}
              className="px-2.5 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-neutral-200 hover:text-white transition-all cursor-pointer text-xs font-mono"
              title="Start New Thread"
            >
              + New
            </button>
            <button
              onClick={() => setIsSidebarOpen(false)}
              className="p-1.5 rounded-lg text-xs font-mono text-neutral-400 hover:text-white hover:bg-neutral-800 transition-colors cursor-pointer"
              title="Hide Sidebar"
            >
              ✕
            </button>
          </div>
        </div>

        {/* Scrollable Sidebar Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-6">
          {/* Active Documents Ingestion Hub */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-mono font-semibold uppercase tracking-wider text-neutral-400">
                Attached Files ({(activeThread.activeDocuments || []).length}/{MAX_SESSION_FILES})
              </span>
              {(activeThread.activeDocuments || []).length > 0 && (
                <button
                  onClick={handleClearAllDocuments}
                  className="text-[10px] font-mono text-neutral-400 hover:text-rose-400 transition-colors cursor-pointer"
                  title="Clear all documents from this chat session"
                >
                  Clear All
                </button>
              )}
            </div>

            {/* List of active documents */}
            {(activeThread.activeDocuments || []).length > 0 && (
              <div className="space-y-1.5 max-h-56 overflow-y-auto pr-0.5">
                {(activeThread.activeDocuments || []).map((doc) => (
                  <div
                    key={doc.filename}
                    className="p-2.5 rounded-xl bg-[#181820] border border-neutral-700/60 hover:border-neutral-500/80 flex items-start justify-between gap-2 transition-colors"
                  >
                    <div className="overflow-hidden min-w-0">
                      <div className="flex items-center gap-1.5 text-xs font-medium text-blue-300 truncate">
                        <span className="px-1.5 py-0.5 rounded text-[9px] font-mono bg-blue-950 text-blue-300 border border-blue-800/60 font-semibold shrink-0">
                          {doc.filename.split('.').pop()?.toUpperCase() || 'DOC'}
                        </span>
                        <span className="truncate" title={doc.filename}>{doc.filename}</span>
                      </div>
                      <p className="text-[10px] font-mono text-neutral-400 mt-1">
                        {doc.chunksCount || 1} chunks • pgvector HNSW
                      </p>
                    </div>
                    <button
                      onClick={() => handleRemoveDocument(doc.filename)}
                      className="text-neutral-400 hover:text-rose-400 text-xs font-mono p-1 rounded hover:bg-neutral-800 transition-colors cursor-pointer shrink-0"
                      title={`Remove ${doc.filename}`}
                    >
                      <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
                      </svg>
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Upload Dropzone / Button */}
            {(activeThread.activeDocuments || []).length < MAX_SESSION_FILES ? (
              <div
                onClick={() => fileInputRef.current?.click()}
                className={`p-3 rounded-xl border border-dashed border-neutral-700/80 hover:border-neutral-500 bg-[#15151a] hover:bg-[#191920] cursor-pointer transition-colors text-center ${
                  uploadingFile ? 'opacity-50 pointer-events-none' : ''
                }`}
              >
                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={handleFileUpload}
                  className="hidden"
                  multiple
                  accept=".pdf,.docx,.doc,.pptx,.ppt,.txt,.md,.py,.json,.csv,.html,.xml,.yaml,.yml,.sh,.sql"
                />
                <p className="text-xs text-neutral-200 font-medium font-mono">
                  {(activeThread.activeDocuments || []).length > 0 ? '+ Add More Files' : 'Upload Knowledge Files'}
                </p>
                <p className="text-[10px] text-neutral-400 font-mono mt-1">
                  Multi-file • PDF, DOCX, TXT, MD, PY, SQL
                </p>
              </div>
            ) : (
              <div className="p-2.5 rounded-xl border border-neutral-800 bg-[#141418] text-center">
                <p className="text-[10px] font-mono text-amber-400/90">
                  Maximum {MAX_SESSION_FILES} files reached for this chat.
                </p>
              </div>
            )}

            {uploadFeedback && (
              <div
                className={`text-[11px] font-mono p-2.5 rounded-lg border animate-fade-in ${
                  uploadFeedback.startsWith('Blocked') || uploadFeedback.startsWith('Upload error')
                    ? 'text-rose-300 bg-rose-950/50 border-rose-800/60'
                    : 'text-emerald-300 bg-emerald-950/40 border-emerald-800/40'
                }`}
              >
                <span className="font-semibold block mb-0.5">
                  {uploadFeedback.startsWith('Blocked') || uploadFeedback.startsWith('Upload error')
                    ? '[SECURITY INTERCEPTION]'
                    : '[INDEXED SUCCESSFULLY]'}
                </span>
                <span className="leading-snug block">{uploadFeedback}</span>
              </div>
            )}
          </div>

          {/* Persona Selector */}
          <div className="space-y-2">
            <span className="text-[11px] font-mono font-semibold uppercase tracking-wider text-neutral-400">
              Agent Persona
            </span>
            <div className="grid grid-cols-1 gap-1.5">
              {PERSONAS.map((p) => (
                <button
                  key={p.id}
                  onClick={() => {
                    setPersona(p.id);
                    if (window.innerWidth < 1024) setIsSidebarOpen(false);
                  }}
                  className={`text-left px-3 py-2 rounded-xl text-xs font-medium transition-all cursor-pointer ${
                    persona === p.id
                      ? 'bg-neutral-800 text-white border border-neutral-600/70 shadow-sm'
                      : 'text-neutral-400 hover:text-neutral-200 hover:bg-neutral-800/40 border border-transparent'
                  }`}
                >
                  <div className="font-semibold text-neutral-200">{p.label}</div>
                  <div className="text-[10px] text-neutral-400 font-mono truncate">{p.desc}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Conversation Sessions List */}
          <div className="space-y-2">
            <span className="text-[11px] font-mono font-semibold uppercase tracking-wider text-neutral-400">
              Recent Threads
            </span>
            <div className="space-y-1">
              {threads.map((t) => (
                <button
                  key={t.id}
                  onClick={() => {
                    setActiveThreadId(t.id);
                    if (window.innerWidth < 1024) setIsSidebarOpen(false);
                  }}
                  className={`w-full text-left px-3 py-2 rounded-lg text-xs truncate transition-colors cursor-pointer flex items-center justify-between ${
                    t.id === activeThreadId
                      ? 'bg-neutral-800 text-white font-medium border border-neutral-700/60'
                      : 'text-neutral-400 hover:text-neutral-200 hover:bg-neutral-800/30'
                  }`}
                >
                  <span className="truncate">{t.title}</span>
                  <span className="text-[10px] font-mono text-neutral-500 shrink-0 ml-2">
                    {t.createdAt}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </aside>

      {/* -------------------- MAIN CHAT AREA -------------------- */}
      <div className="flex-1 flex flex-col h-full bg-[#09090c] overflow-hidden relative">
        {/* Top Navbar */}
        <header className="h-14 px-2.5 sm:px-6 flex items-center justify-between bg-[#111116]/95 backdrop-blur-md shrink-0 z-10 gap-1.5 sm:gap-2 border-b border-neutral-800/60">
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
            {/* Sidebar Toggle Button */}
            <button
              onClick={() => setIsSidebarOpen(!isSidebarOpen)}
              className="px-2 sm:px-2.5 py-1.5 rounded-lg text-xs font-mono bg-neutral-800/90 hover:bg-neutral-700 text-neutral-200 hover:text-white border border-neutral-700/60 transition-colors cursor-pointer shrink-0 flex items-center gap-1.5"
              title={isSidebarOpen ? 'Collapse Sidebar' : 'Expand Sidebar'}
            >
              <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <line x1="3" y1="12" x2="21" y2="12"></line>
                <line x1="3" y1="6" x2="21" y2="6"></line>
                <line x1="3" y1="18" x2="21" y2="18"></line>
              </svg>
              <span className="hidden sm:inline">{isSidebarOpen ? 'Hide' : 'Sidebar'}</span>
            </button>

            {/* Mode Switcher Tabs */}
            <div className="flex items-center p-0.5 rounded-xl bg-neutral-900 border border-neutral-800 shrink-0">
              <button
                onClick={() => setActiveTab('rag')}
                className={`px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-lg text-xs font-mono font-medium transition-all cursor-pointer ${
                  activeTab === 'rag'
                    ? 'bg-neutral-800 text-white shadow-sm'
                    : 'text-neutral-400 hover:text-neutral-200'
                }`}
              >
                <span className="sm:hidden">RAG</span>
                <span className="hidden sm:inline">Agentic RAG</span>
              </button>
              <button
                onClick={() => setActiveTab('code')}
                className={`px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-lg text-xs font-mono font-medium transition-all cursor-pointer ${
                  activeTab === 'code'
                    ? 'bg-neutral-800 text-white shadow-sm'
                    : 'text-neutral-400 hover:text-neutral-200'
                }`}
              >
                <span className="sm:hidden">Code</span>
                <span className="hidden sm:inline">Code Studio</span>
              </button>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              onClick={() => setShowGraphModal(true)}
              className="px-2 sm:px-3 py-1.5 rounded-lg bg-neutral-800/80 hover:bg-neutral-700 text-neutral-200 hover:text-white text-xs font-mono border border-neutral-700/50 cursor-pointer transition-colors flex items-center gap-1.5"
              title="Workflow Graph"
            >
              <svg className="w-3.5 h-3.5 text-purple-400 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="6" cy="6" r="3"></circle>
                <circle cx="18" cy="18" r="3"></circle>
                <path d="M6 9v12M18 9v12M6 12h12"></path>
              </svg>
              <span className="hidden sm:inline">Workflow Graph</span>
              <span className="sm:hidden text-[11px]">Graph</span>
            </button>

            <button
              onClick={() => setShowSettings(!showSettings)}
              className="px-2 sm:px-3 py-1.5 rounded-lg bg-neutral-800/80 hover:bg-neutral-700 text-neutral-200 hover:text-white border border-neutral-700/50 cursor-pointer transition-colors text-xs font-mono flex items-center gap-1.5"
              title="Parameters (Professional Purpose Only - Keep Off by default)"
            >
              <svg className="w-3.5 h-3.5 text-neutral-400 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <line x1="4" y1="21" x2="4" y2="14"></line>
                <line x1="4" y1="10" x2="4" y2="3"></line>
                <line x1="12" y1="21" x2="12" y2="12"></line>
                <line x1="12" y1="8" x2="12" y2="3"></line>
                <line x1="20" y1="21" x2="20" y2="16"></line>
                <line x1="20" y1="12" x2="20" y2="3"></line>
                <line x1="1" y1="14" x2="7" y2="14"></line>
                <line x1="9" y1="8" x2="15" y2="8"></line>
                <line x1="17" y1="16" x2="23" y2="16"></line>
              </svg>
              <span className="hidden sm:inline">Parameters</span>
              <span className="sm:hidden text-[11px]">Params</span>
              <span className="text-[9px] px-1 py-0.2 rounded bg-neutral-800 text-neutral-400 border border-neutral-700/70 font-mono">
                Pro
              </span>
            </button>
          </div>
        </header>

        {/* Messages Viewport */}
        <div className="flex-1 overflow-y-auto px-2.5 sm:px-6 md:px-8 py-3.5 sm:py-6 space-y-4 sm:space-y-6 select-text">
          {/* Active Session Saved Files Banner */}
          {(activeThread.activeDocuments || []).length > 0 && (
            <div className="max-w-4xl mx-auto w-full p-3 sm:p-3.5 rounded-xl bg-[#15151c] border border-neutral-700/70 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 overflow-hidden">
                <span className="p-1.5 sm:p-2 rounded-lg bg-blue-950/80 border border-blue-800/60 text-blue-300 text-xs shrink-0 font-mono font-bold">
                  {(activeThread.activeDocuments || []).length} SAVED
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-xs font-semibold text-neutral-200">
                      Saved Documents in this Chat
                    </span>
                    <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-neutral-800 text-neutral-400 border border-neutral-700">
                      Session Isolated • pgvector & Neon Postgres
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap mt-1">
                    {(activeThread.activeDocuments || []).map((doc) => (
                      <span
                        key={doc.filename}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#1a1a24] border border-neutral-700 text-[11px] font-mono text-blue-300"
                        title={doc.filename}
                      >
                        <span className="truncate max-w-[130px] sm:max-w-[180px]">{doc.filename}</span>
                        <span className="text-[9px] text-neutral-400">({doc.chunksCount || 1} chunks)</span>
                      </span>
                    ))}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                <button
                  onClick={() => handleSendMessage("What files have you saved in this chat?")}
                  className="px-2.5 py-1 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-[11px] font-mono text-neutral-200 hover:text-white border border-neutral-700 transition-colors cursor-pointer"
                  title="Ask assistant to inspect saved files"
                >
                  Inspect Files
                </button>
                <button
                  onClick={handleClearAllDocuments}
                  className="px-2 py-1 rounded-lg hover:bg-rose-950/40 text-[11px] font-mono text-neutral-400 hover:text-rose-400 border border-transparent hover:border-rose-800/50 transition-colors cursor-pointer"
                  title="Clear all saved documents from this chat"
                >
                  Clear
                </button>
              </div>
            </div>
          )}

          {activeThread.messages.length === 0 ? (
            /* Clean Empty State Hero */
            <div className="max-w-3xl mx-auto my-auto py-6 sm:py-12 flex flex-col items-center text-center space-y-4 sm:space-y-6 px-1">
              <div>
                <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-white dancing-script">
                  Cognivault
                </h1>
                <p className="text-[11px] sm:text-xs text-neutral-400 font-mono mt-1">
                  Enterprise Agentic RAG • Memory • Dual Embeddings
                </p>
              </div>

              {/* Starter Prompt Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3 w-full max-w-2xl text-left pt-1 sm:pt-2">
                {STARTER_PROMPTS.map((p, idx) => (
                  <button
                    key={idx}
                    onClick={() => {
                      handleSendMessage(p.query);
                      if (window.innerWidth < 1024) setIsSidebarOpen(false);
                    }}
                    className="p-3 sm:p-3.5 rounded-xl bg-[#141419] hover:bg-[#1b1b22] border border-neutral-800 hover:border-neutral-700 text-left transition-all cursor-pointer group active:scale-[0.99]"
                  >
                    <div className="text-xs font-semibold text-neutral-200 group-hover:text-white">
                      {p.title}
                    </div>
                    <p className="text-[11px] text-neutral-400 mt-1 line-clamp-2 leading-relaxed">
                      {p.desc}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            /* Active Messages List */
            activeThread.messages.map((m) => (
              <div
                key={m.id}
                className={`max-w-4xl mx-auto flex flex-col ${
                  m.role === 'user' ? 'items-end' : 'items-start'
                }`}
              >
                {/* User Message Bubble */}
                {m.role === 'user' ? (
                  <div className="max-w-[88%] sm:max-w-[82%] rounded-2xl px-3.5 py-2.5 sm:px-5 sm:py-3.5 bg-[#202027] border border-neutral-700/70 text-neutral-100 shadow-md">
                    <p className="text-xs sm:text-sm leading-relaxed whitespace-pre-wrap break-words">{m.content}</p>
                    <span className="text-[10px] font-mono text-neutral-400 mt-1.5 block text-right">
                      {m.timestamp}
                    </span>
                  </div>
                ) : (
                  /* Assistant Message Card */
                  <div className="w-full rounded-2xl p-3 sm:p-5 bg-[#141419] border border-neutral-800 shadow-lg space-y-3 sm:space-y-4 overflow-hidden">
                    {/* Header */}
                    <div className="flex items-center justify-between border-b border-neutral-800/80 pb-2.5">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-neutral-200">
                          LangGraph StateGraph
                        </span>
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-neutral-800 text-neutral-400 border border-neutral-700">
                          {persona}
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => copyToClipboard(m.content, m.id)}
                          className="text-neutral-400 hover:text-white px-2 py-0.5 rounded hover:bg-neutral-800 transition-colors cursor-pointer text-[11px] font-mono"
                          title="Copy Answer"
                        >
                          {copiedId === m.id ? 'Copied' : 'Copy'}
                        </button>
                      </div>
                    </div>

                    {/* Execution Reasoning / Thoughts Accordion */}
                    {m.thought_process && m.thought_process.length > 0 && (
                      <div className="rounded-xl border border-neutral-800 bg-[#0e0e12] overflow-hidden">
                        <button
                          onClick={() => toggleThoughts(m.id)}
                          className="w-full px-3.5 py-2 flex items-center justify-between text-xs font-mono text-neutral-300 hover:text-white cursor-pointer bg-neutral-900/50"
                        >
                          <span>
                            {expandedThoughts[m.id] ? '[–] Reasoning Trace' : '[+] Reasoning Trace'}{' '}
                            ({m.thought_process.length} steps)
                          </span>
                          <span className="text-[10px] text-neutral-500">
                            {expandedThoughts[m.id] ? 'Collapse' : 'Expand'}
                          </span>
                        </button>

                        {expandedThoughts[m.id] && (
                          <div className="p-3 border-t border-neutral-800 space-y-1.5 font-mono text-[11px]">
                            {m.thought_process.map((step, sIdx) => (
                              <div
                                key={sIdx}
                                className="flex items-start gap-2 text-neutral-300 bg-[#16161d] p-2 rounded"
                              >
                                <span className="text-purple-400 font-bold shrink-0">
                                  {`0${sIdx + 1}`}.
                                </span>
                                <span>{step}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Guardrails Alert Banner if Blocked */}
                    {m.isGuardrailBlocked && (
                      <div className="p-3.5 rounded-xl bg-amber-950/40 border border-amber-800/60 text-amber-200">
                        <h4 className="text-xs font-mono font-semibold">
                          [SAFETY INTERCEPTION: NeMo Guardrails Activated]
                        </h4>
                        <p className="text-xs text-amber-300/90 mt-1 leading-relaxed">
                          This prompt was flagged by the zero-trust safety rail for policy
                          intervention or injection defense.
                        </p>
                      </div>
                    )}

                    {/* Formatted Markdown Answer Content */}
                    <div className="w-full overflow-hidden">
                      <MarkdownRenderer content={m.content} />
                    </div>

                    {/* Code Studio Code Snippet (if any) */}
                    {m.codeSnippet && (
                      <div className="pt-2">
                        <div className="text-xs font-mono text-neutral-400 mb-1.5 flex items-center justify-between">
                          <span>Verified AST Output ({m.codeLanguage})</span>
                        </div>
                        <CodeBlock
                          language={m.codeLanguage || 'python'}
                          filename={`solution.${m.codeLanguage === 'typescript' ? 'ts' : m.codeLanguage === 'javascript' ? 'js' : 'py'}`}
                          code={m.codeSnippet}
                        />
                      </div>
                    )}

                    {/* Sources Provenance Section */}
                    {m.sources && m.sources.length > 0 && (
                      <div className="pt-3 border-t border-neutral-800/80">
                        <span className="text-[11px] font-mono text-neutral-400 font-semibold block mb-2">
                          Sources & Citations ({m.sources.length})
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {m.sources.map((src, idx) => (
                            <span
                              key={idx}
                              className="px-2 py-1 rounded-md bg-[#191920] border border-neutral-800 text-[11px] font-mono text-blue-300"
                            >
                              [Ref {idx + 1}] {src}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="text-[10px] font-mono text-neutral-500 pt-1 flex items-center justify-between">
                      <span>Status: {m.status || 'Complete'}</span>
                      <span>{m.timestamp}</span>
                    </div>
                  </div>
                )}
              </div>
            ))
          )}

          {/* Loading Indicator */}
          {isLoading && (
            <div className="max-w-4xl mx-auto flex items-center gap-3 p-4 rounded-xl bg-[#141419] border border-neutral-800 text-neutral-300">
              <span className="w-2 h-2 rounded-full bg-blue-400 animate-ping" />
              <span className="text-xs font-mono">
                {activeTab === 'code'
                  ? 'Compiling code solution via Groq LPU...'
                  : 'Orchestrating LangGraph StateGraph • Querying pgvector • Reranking via FlashRank...'}
              </span>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* -------------------- BOTTOM QUERY INPUT AREA -------------------- */}
        <div className="p-2 sm:p-4 md:p-6 shrink-0 bg-transparent pb-3 sm:pb-6">
          <div className="max-w-4xl mx-auto space-y-1.5 sm:space-y-2">
            {/* Optional Code Context Input Box (Code Studio Mode) */}
            {activeTab === 'code' && showCodeContextInput && (
              <div className="p-2.5 sm:p-3 rounded-xl bg-[#15151a] border border-neutral-700/60 space-y-2 animate-fade-in">
                <div className="flex items-center justify-between text-xs font-mono text-neutral-300">
                  <span>Target Code Context</span>
                  <button
                    onClick={() => setShowCodeContextInput(false)}
                    className="text-neutral-400 hover:text-white cursor-pointer text-xs"
                  >
                    Close
                  </button>
                </div>
                <textarea
                  value={codeContext}
                  onChange={(e) => setCodeContext(e.target.value)}
                  placeholder="// Paste existing code snippet for debug, refactor, or optimization..."
                  className="w-full h-16 sm:h-20 bg-[#0d0d10] rounded-lg p-2 font-mono text-xs text-neutral-200 border border-neutral-700/60 focus:outline-none focus:border-blue-500 resize-none"
                />
              </div>
            )}

            {/* Input Bar Container */}
            <div className="relative rounded-2xl bg-[#17171d] border border-neutral-700/70 p-1.5 sm:p-2.5 shadow-xl focus-within:border-neutral-500 transition-colors">
              <textarea
                value={inputQuery}
                onChange={(e) => setInputQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSendMessage();
                  }
                }}
                placeholder={
                  activeTab === 'code'
                    ? 'Ask a coding question or debug request...'
                    : (activeThread.activeDocuments || []).length === 1
                    ? `Query against ${activeThread.activeDocuments![0].filename}...`
                    : (activeThread.activeDocuments || []).length > 1
                    ? `Query across ${(activeThread.activeDocuments || []).length} attached documents...`
                    : 'Query knowledge base (e.g., SRIOV, HNSW, guardrails)...'
                }
                rows={1}
                className="w-full bg-transparent px-2 sm:px-3 py-1 text-xs sm:text-sm text-neutral-100 placeholder-neutral-500 focus:outline-none resize-none font-sans min-h-[38px] max-h-32"
              />

              <div className="flex items-center justify-between pt-1 px-1 sm:px-2 gap-1.5">
                <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                  {/* File Upload Trigger */}
                  <button
                    onClick={() => fileInputRef.current?.click()}
                    disabled={(activeThread.activeDocuments || []).length >= MAX_SESSION_FILES}
                    className="px-2 sm:px-2.5 py-1 rounded-lg text-[11px] sm:text-xs font-mono bg-neutral-800 hover:bg-neutral-700 text-neutral-300 hover:text-white disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer border border-neutral-700/60 shrink-0 flex items-center gap-1"
                    title={
                      (activeThread.activeDocuments || []).length >= MAX_SESSION_FILES
                        ? `Maximum ${MAX_SESSION_FILES} files reached`
                        : 'Upload Documents (PDF, DOCX, TXT, MD, PYTHON, SQL)'
                    }
                  >
                    <svg className="w-3 h-3 text-neutral-400 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15.172 7l-6.586 6.586a2 2 0 102.828 2.828l6.414-6.586a4 4 0 00-5.656-5.656l-6.415 6.585a6 6 0 108.486 8.486L20.5 13"></path>
                    </svg>
                    <span className="hidden sm:inline">Attach File</span>
                    <span className="sm:hidden">Attach</span>
                  </button>

                  {/* Code Context Toggle (In Code Mode) */}
                  {activeTab === 'code' && (
                    <button
                      onClick={() => setShowCodeContextInput(!showCodeContextInput)}
                      className={`px-2 py-1 rounded-lg text-[11px] sm:text-xs font-mono transition-colors cursor-pointer border shrink-0 ${
                        showCodeContextInput
                          ? 'bg-amber-950 text-amber-300 border-amber-800'
                          : 'bg-neutral-800 text-neutral-300 hover:text-white border-neutral-700/60'
                      }`}
                    >
                      {showCodeContextInput ? 'Context On' : '+ Context'}
                    </button>
                  )}

                  {/* Active Document Tags / Chips */}
                  {(activeThread.activeDocuments || []).length > 0 && (
                    <div className="flex items-center gap-1.5 overflow-x-auto max-w-[150px] sm:max-w-[340px] py-0.5 scrollbar-none">
                      {(activeThread.activeDocuments || []).map((doc) => (
                        <span
                          key={doc.filename}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-neutral-800 border border-neutral-700 text-[10px] font-mono text-neutral-200 shrink-0"
                        >
                          <span className="truncate max-w-[80px] sm:max-w-[120px]">{doc.filename}</span>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleRemoveDocument(doc.filename);
                            }}
                            className="text-neutral-400 hover:text-rose-400 cursor-pointer text-xs leading-none"
                            title={`Remove ${doc.filename}`}
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* Send Button */}
                <button
                  onClick={() => handleSendMessage()}
                  disabled={!inputQuery.trim() || isLoading}
                  className="px-3.5 sm:px-4 py-1 sm:py-1.5 rounded-xl bg-white text-black hover:bg-neutral-200 disabled:opacity-30 disabled:cursor-not-allowed font-semibold text-xs transition-all cursor-pointer shadow-md active:scale-95 shrink-0 flex items-center gap-1"
                >
                  <span>Send</span>
                  <svg className="w-3 h-3 text-black shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                    <line x1="22" y1="2" x2="11" y2="13"></line>
                    <polygon points="22 2 15 22 11 13 2 9 22 2"></polygon>
                  </svg>
                </button>
              </div>
            </div>

            {/* Bottom Telemetry Bar */}
            <div className="flex items-center justify-between px-1 text-[10px] font-mono text-neutral-500">
              <span className="hidden sm:inline">Enter to send • Shift+Enter for new line</span>
              <span className="sm:hidden text-[9px] text-neutral-500">Cognivault Enterprise AI</span>
              <span className="hidden sm:inline">Session: {activeThreadId}</span>
            </div>
          </div>
        </div>
      </div>

      {/* -------------------- RAG PARAMETERS DRAWER -------------------- */}
      {showSettings && (
        <>
          <div
            onClick={() => setShowSettings(false)}
            className="fixed inset-0 bg-black/75 backdrop-blur-sm z-40 transition-opacity"
          />
          <div className="fixed inset-y-0 right-0 w-full sm:w-96 bg-[#141419] border-l border-neutral-800 shadow-2xl z-50 p-4 sm:p-6 flex flex-col justify-between animate-in slide-in-from-right duration-200 max-w-[100vw]">
            <div className="space-y-5 overflow-y-auto">
              <div className="flex items-center justify-between border-b border-neutral-800 pb-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-mono text-xs font-bold uppercase tracking-wider text-neutral-100">
                      RAG Engine Parameters
                    </h3>
                    <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-neutral-800 text-amber-300 border border-amber-800/40 font-semibold">
                      PRO ONLY
                    </span>
                  </div>
                  <p className="text-[10px] text-neutral-400 font-mono mt-0.5">
                    Advanced Model & Retrieval Configuration
                  </p>
                </div>
                <button
                  onClick={() => setShowSettings(false)}
                  className="text-neutral-400 hover:text-white text-xs font-mono px-2 py-1 rounded bg-neutral-800 cursor-pointer"
                >
                  Close
                </button>
              </div>

              {/* Prominent Disclaimer Banner */}
              <div className="p-3.5 rounded-xl bg-[#181820] border border-amber-800/40 text-neutral-300 space-y-1.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-300 font-mono">
                  <svg className="w-3.5 h-3.5 shrink-0 text-amber-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                  </svg>
                  <span>Professional Purpose Only</span>
                </div>
                <p className="text-[11px] font-sans text-neutral-400 leading-relaxed">
                  Only for professional purpose — no need to activate this. Production defaults (Deterministic Temperature: 0.1, Top-5 FlashRank reranked context) are already pre-calibrated for maximum accuracy and zero hallucination. Keep turned off for normal chat.
                </p>
              </div>

              {/* Activation Switch */}
              <div className="p-3 rounded-xl bg-[#0f0f13] border border-neutral-800 flex items-center justify-between">
                <div>
                  <span className="text-xs font-mono font-medium text-neutral-200 block">
                    Custom Tuning Parameters
                  </span>
                  <span className="text-[10px] font-mono text-neutral-500">
                    {customParamsEnabled ? 'Active (Overrides defaults)' : 'Turned Off (Production defaults active)'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setCustomParamsEnabled(!customParamsEnabled)}
                  className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                    customParamsEnabled ? 'bg-amber-600' : 'bg-neutral-800'
                  }`}
                  title={customParamsEnabled ? 'Disable Custom Tuning' : 'Enable Custom Tuning (Pro Only)'}
                >
                  <span
                    className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${
                      customParamsEnabled ? 'translate-x-4' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              {/* Sliders and Controls (Disabled/Locked when customParamsEnabled is false) */}
              <div
                className={`space-y-5 transition-opacity ${
                  !customParamsEnabled ? 'opacity-30 pointer-events-none select-none' : ''
                }`}
              >
                {/* Temperature Slider */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-mono">
                    <span className="text-neutral-300">Temperature</span>
                    <span className="text-blue-400 font-semibold">{temperature}</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.05"
                    value={temperature}
                    disabled={!customParamsEnabled}
                    onChange={(e) => setTemperature(parseFloat(e.target.value))}
                    className="w-full accent-blue-500 cursor-pointer"
                  />
                  <p className="text-[10px] text-neutral-500 font-mono">
                    0.0 = Deterministic/Factual • 1.0 = Creative/Exploratory
                  </p>
                </div>

                {/* Top-K Chunks Slider */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-mono">
                    <span className="text-neutral-300">Top-K Context Chunks</span>
                    <span className="text-blue-400 font-semibold">{topK}</span>
                  </div>
                  <input
                    type="range"
                    min="1"
                    max="15"
                    step="1"
                    value={topK}
                    disabled={!customParamsEnabled}
                    onChange={(e) => setTopK(parseInt(e.target.value))}
                    className="w-full accent-blue-500 cursor-pointer"
                  />
                  <p className="text-[10px] text-neutral-500 font-mono">
                    Number of pgvector chunks to rerank via FlashRank
                  </p>
                </div>

                {/* Custom System Instruction */}
                <div className="space-y-1.5">
                  <label className="text-xs font-mono text-neutral-300 block">
                    Custom System Prompt
                  </label>
                  <textarea
                    value={systemPrompt}
                    disabled={!customParamsEnabled}
                    onChange={(e) => setSystemPrompt(e.target.value)}
                    placeholder="e.g., Focus specifically on hardware bypass, memory layout, and latency."
                    rows={3}
                    className="w-full bg-[#0d0d10] border border-neutral-700/60 rounded-xl p-2.5 text-xs text-neutral-200 focus:outline-none focus:border-blue-500 resize-none font-sans"
                  />
                </div>
              </div>

              {/* Code Studio Defaults */}
              <div className="space-y-3 pt-3 border-t border-neutral-800">
                <span className="text-[11px] font-mono uppercase tracking-wider text-neutral-400 font-semibold block">
                  Code Studio Engine
                </span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => setCodeEngine('groq')}
                    className={`p-2 rounded-xl text-xs font-mono border text-center cursor-pointer transition-all ${
                      codeEngine === 'groq'
                        ? 'bg-amber-950/40 border-amber-600 text-amber-300'
                        : 'border-neutral-800 text-neutral-400 hover:text-white'
                    }`}
                  >
                    Groq LPU
                  </button>
                  <button
                    onClick={() => setCodeEngine('gemini')}
                    className={`p-2 rounded-xl text-xs font-mono border text-center cursor-pointer transition-all ${
                      codeEngine === 'gemini'
                        ? 'bg-blue-950/40 border-blue-600 text-blue-300'
                        : 'border-neutral-800 text-neutral-400 hover:text-white'
                    }`}
                  >
                    Gemini Flash
                  </button>
                </div>

                {/* Code Studio Language */}
                <div className="space-y-2 pt-2">
                  <span className="text-[11px] font-mono uppercase tracking-wider text-neutral-400 font-semibold block">
                    Target Language
                  </span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {['python', 'javascript', 'typescript', 'rust', 'go', 'sql'].map((lang) => (
                      <button
                        key={lang}
                        onClick={() => setCodeLanguage(lang)}
                        className={`py-1 px-2 rounded-lg text-[11px] font-mono border text-center cursor-pointer transition-all ${
                          codeLanguage === lang
                            ? 'bg-amber-950/40 border-amber-600 text-amber-300 font-semibold'
                            : 'border-neutral-800 text-neutral-400 hover:text-white'
                        }`}
                      >
                        {lang}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div className="pt-4 border-t border-neutral-800">
              <button
                onClick={() => setShowSettings(false)}
                className="w-full py-2 rounded-xl bg-white text-black font-semibold text-xs hover:bg-neutral-200 transition-colors cursor-pointer"
              >
                Apply Settings
              </button>
            </div>
          </div>
        </>
      )}

      {/* -------------------- AI WORKFLOW GRAPH MODAL -------------------- */}
      {showGraphModal && (
        <AiWorkflowGraph
          onClose={() => setShowGraphModal(false)}
          backendUrl={BACKEND_URL}
        />
      )}
    </div>
  );
};

export default RagChatbotPage;
