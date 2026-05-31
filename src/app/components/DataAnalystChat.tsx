import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import { Bot, Loader2, MessageSquareText, Send, X } from 'lucide-react';
import { deterministicAnswer, loadAnalystMart, runAnalystQuery } from '../analyst/analystEngine';
import type { AnalystPlan, AnalystResult } from '../analyst/analystEngine';

type ChatMessage = {
  id: string;
  role: 'assistant' | 'user';
  content: string;
  isError?: boolean;
};

type PreviousAnalysisContext = {
  question: string;
  answer_summary: string;
  plan: Pick<AnalystPlan, 'dataset' | 'kind' | 'metric' | 'groupBy' | 'filters' | 'splitYear' | 'comparisonPeriods' | 'comparisonSort' | 'threshold'>;
  result: {
    dataset?: string;
    kind: AnalystResult['kind'];
    periods?: AnalystResult['periods'];
    split_year?: AnalystResult['split_year'];
    totals?: AnalystResult['totals'];
    rows: Array<Record<string, unknown>>;
  };
};

const PAGE_LABELS: Record<string, string> = {
  '/': 'Regional Overview',
  '/donor-profile': 'Donor Profile',
  '/recipient-profile': 'Recipient Profile',
  '/un-decade': 'UN Decade',
  '/themes': 'Themes',
  '/climate-finance': 'Climate Finance',
  '/about': 'About',
};

const SAMPLE_PROMPTS = [
  'Which donors dominate transport finance?',
  'Compare the main transport modes.',
  'What changed after 2015?',
];

function makeId() {
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function buildChatContext(pageLabel: string, pathname: string) {
  return {
    dashboard: 'Asia and the Pacific Transport Development Finance Explorer',
    page: pageLabel,
    route: pathname,
    scope: 'ATO economies and Asia regional recipients in the CRS transport finance dataset',
    client_context_note: 'The backend plans a safe query, the browser runs the calculation locally, and the backend interprets the computed result.',
  };
}

function analystBaseEndpoint() {
  const configured = import.meta.env.VITE_ANALYST_API_URL?.trim();
  if (configured) return configured;
  return import.meta.env.DEV ? 'http://localhost:8787' : '';
}

function endpointFor(base: string, pathname: '/plan' | '/answer') {
  let url: URL;
  try {
    url = new URL(base);
  } catch {
    throw new Error('The analyst backend URL is invalid. Check VITE_ANALYST_API_URL and rebuild the dashboard.');
  }
  const basePath = url.pathname.replace(/\/(?:plan|answer)\/?$/, '').replace(/\/$/, '');
  url.pathname = `${basePath}${pathname}`;
  url.search = '';
  url.hash = '';
  return url.toString();
}

function compactRowForMemory(row: AnalystResult['rows'][number]) {
  const base: Record<string, unknown> = {
    label: row.label,
    fields: row.fields,
  };

  if ('values' in row) {
    base.values = row.values;
    base.share = row.share;
    base.cumulative_share = row.cumulative_share;
  } else {
    base.before_or_at = row.before_or_at?.values;
    base.after = row.after?.values;
    base.change = row.change;
    base.pct_change = row.pct_change;
  }

  return base;
}

function buildPreviousAnalysisContext(
  question: string,
  plan: AnalystPlan,
  result: AnalystResult,
  answer: string,
): PreviousAnalysisContext {
  return {
    question: question.slice(0, 500),
    answer_summary: answer.slice(0, 700),
    plan: {
      dataset: plan.dataset,
      kind: plan.kind,
      metric: plan.metric,
      groupBy: plan.groupBy,
      filters: plan.filters,
      splitYear: plan.splitYear,
      comparisonPeriods: plan.comparisonPeriods,
      comparisonSort: plan.comparisonSort,
      threshold: plan.threshold,
    },
    result: {
      dataset: result.dataset?.id,
      kind: result.kind,
      periods: result.periods,
      split_year: result.split_year,
      totals: result.totals,
      rows: result.rows.slice(0, 6).map(compactRowForMemory),
    },
  };
}

function shouldSendPreviousAnalysis(question: string, hasPrevious: boolean) {
  if (!hasPrevious) return false;
  const text = question.toLowerCase();
  return (
    /\b(that|those|them|it|same|previous|earlier|above|shift|change|increase|decrease|explain|breakdown|break down|what about)\b/.test(text) ||
    text.length < 90
  );
}

export function DataAnalystChat() {
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      content: 'Ask me about the dashboard data. I will have the backend plan a safe query, calculate it in your browser, then interpret the result.',
    },
  ]);
  const [loading, setLoading] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const previousAnalysisRef = useRef<PreviousAnalysisContext | null>(null);

  const endpoint = analystBaseEndpoint();
  const pageLabel = PAGE_LABELS[location.pathname] ?? 'Dashboard';
  const chatContext = useMemo(() => buildChatContext(pageLabel, location.pathname), [pageLabel, location.pathname]);

  useEffect(() => {
    if (!open) return;
    messagesEndRef.current?.scrollIntoView({ block: 'end' });
  }, [messages, loading, open]);

  async function sendMessage(text: string) {
    const question = text.trim();
    if (!question || loading) return;

    const userMessage: ChatMessage = {
      id: makeId(),
      role: 'user',
      content: question,
    };

    setMessages((current) => [...current, userMessage]);
    setInput('');

    if (!endpoint) {
      setMessages((current) => [
        ...current,
        {
          id: makeId(),
          role: 'assistant',
          isError: true,
          content: 'The analyst backend is not connected in this build. Set VITE_ANALYST_API_URL to your Worker endpoint, then rebuild the GitHub Pages app.',
        },
      ]);
      return;
    }

    setLoading(true);
    try {
      const previousAnalysis = shouldSendPreviousAnalysis(question, Boolean(previousAnalysisRef.current))
        ? previousAnalysisRef.current
        : null;
      const requestContext = previousAnalysis
        ? { ...chatContext, previous_analysis: previousAnalysis }
        : chatContext;

      const planResponse = await fetch(endpointFor(endpoint, '/plan'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: question,
          context: requestContext,
          history: messages.slice(-6).map(({ role, content }) => ({ role, content })),
        }),
      });
      const planData = await planResponse.json().catch(() => ({}));

      if (!planResponse.ok) {
        throw new Error(planData.error || `The analyst planner returned HTTP ${planResponse.status}.`);
      }

      const mart = await loadAnalystMart(planData.plan?.dataset);
      const result = runAnalystQuery(mart, planData.plan);
      const plan = result.plan;
      const localFallbackAnswer = deterministicAnswer(result);

      const answerResponse = await fetch(endpointFor(endpoint, '/answer'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: question,
          context: requestContext,
          plan,
          result,
        }),
      });
      const answerData = await answerResponse.json().catch(() => ({}));

      if (!answerResponse.ok) {
        throw new Error(answerData.error || `The analyst answer endpoint returned HTTP ${answerResponse.status}.`);
      }

      const assistantAnswer = answerData.answer || localFallbackAnswer;
      previousAnalysisRef.current = buildPreviousAnalysisContext(question, plan, result, assistantAnswer);

      setMessages((current) => [
        ...current,
        {
          id: makeId(),
          role: 'assistant',
          content: assistantAnswer,
        },
      ]);
    } catch (error) {
      setMessages((current) => [
        ...current,
        {
          id: makeId(),
          role: 'assistant',
          isError: true,
          content: error instanceof Error ? error.message : 'Something went wrong while contacting the analyst backend.',
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void sendMessage(input);
  }

  return (
    <div className="fixed bottom-4 right-4 z-[90] sm:bottom-6 sm:right-6">
      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="flex h-12 w-12 items-center justify-center rounded-full bg-[#002147] text-white shadow-xl shadow-slate-900/20 transition hover:bg-[#05366f] focus:outline-none focus:ring-4 focus:ring-sky-200"
          aria-label="Open AI analyst chat"
          title="Open AI analyst chat"
        >
          <MessageSquareText size={22} />
        </button>
      ) : (
        <section className="flex max-h-[min(680px,calc(100vh-2rem))] w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-2xl shadow-slate-900/20 sm:w-[430px]">
          <header className="flex items-center justify-between border-b border-slate-200 bg-[#002147] px-4 py-3 text-white">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-md bg-white/10">
                <Bot size={18} />
              </div>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">AI Data Analyst</p>
                <p className="truncate text-[11px] text-blue-100/75">{pageLabel}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="flex h-8 w-8 items-center justify-center rounded-md text-blue-100 transition hover:bg-white/10 hover:text-white focus:outline-none focus:ring-2 focus:ring-white/50"
              aria-label="Close AI analyst chat"
              title="Close"
            >
              <X size={17} />
            </button>
          </header>

          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-slate-50 px-4 py-4">
            {messages.map((message) => (
              <div
                key={message.id}
                className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[86%] whitespace-pre-wrap break-words rounded-lg px-3 py-2 text-sm leading-5 ${
                    message.role === 'user'
                      ? 'bg-sky-700 text-white'
                      : message.isError
                        ? 'border border-rose-200 bg-rose-50 text-rose-800'
                        : 'border border-slate-200 bg-white text-slate-700'
                  }`}
                >
                  {message.content}
                </div>
              </div>
            ))}
            {loading && (
              <div className="flex justify-start">
                <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-500">
                  <Loader2 size={15} className="animate-spin" />
                  Thinking
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {messages.length === 1 && (
            <div className="border-t border-slate-100 bg-white px-4 py-3">
              <div className="flex flex-wrap gap-2">
                {SAMPLE_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void sendMessage(prompt)}
                    className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:border-sky-200 hover:bg-sky-50 hover:text-sky-800 focus:outline-none focus:ring-2 focus:ring-sky-200"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          )}

          <form onSubmit={handleSubmit} className="flex gap-2 border-t border-slate-200 bg-white p-3">
            <textarea
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault();
                  void sendMessage(input);
                }
              }}
              rows={2}
              className="min-h-10 flex-1 resize-none rounded-md border border-slate-200 px-3 py-2 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-sky-400 focus:ring-2 focus:ring-sky-100"
              placeholder="Ask a data question"
              disabled={loading}
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-md bg-sky-700 text-white transition hover:bg-sky-800 focus:outline-none focus:ring-2 focus:ring-sky-200 disabled:cursor-not-allowed disabled:bg-slate-300"
              aria-label="Send message"
              title="Send"
            >
              {loading ? <Loader2 size={17} className="animate-spin" /> : <Send size={17} />}
            </button>
          </form>
        </section>
      )}
    </div>
  );
}
