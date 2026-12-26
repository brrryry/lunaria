export interface CopilotProposedAction {
  actionId: string;
  tool: string;
  summary: string;
  endpoint: string;
  method: 'PATCH' | 'PUT';
  payload: Record<string, unknown>;
  status: 'pending' | 'applying' | 'applied' | 'dismissed' | 'error';
  error?: string;
}

export interface CopilotMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  timestamp: string;
  isError?: boolean;
  failedPrompt?: string;
  proposedActions?: CopilotProposedAction[];
}

export interface CopilotHistoryItem {
  role: 'user' | 'model';
  text: string;
}

export type CopilotSseEvent =
  | { type: 'tool_start'; tool?: string; message?: string }
  | { type: 'tool_end'; tool?: string }
  | {
      type: 'proposed_action';
      actionId?: string;
      tool?: string;
      summary?: string;
      endpoint?: string;
      method?: string;
      payload?: Record<string, unknown>;
    }
  | { type: 'chunk'; text?: string }
  | { type: 'error'; message?: string }
  | { type: 'done' };

const VALID_ACTION_STATUSES = new Set<CopilotProposedAction['status']>([
  'pending',
  'applying',
  'applied',
  'dismissed',
  'error',
]);

/**
 * Filters out empty placeholders and client-synthesized error turns,
 * keeps at most `maxItems` recent turns, and truncates text strictly
 * below `ChatHistoryItemDto`'s `@MaxLength(4000)` limit.
 */
export function sanitizeHistory(
  messages: CopilotMessage[],
  maxItems = 10,
  maxChars = 3900,
): CopilotHistoryItem[] {
  return messages
    .filter(
      (m) =>
        (m.role === 'user' || m.role === 'model') &&
        !m.isError &&
        typeof m.text === 'string' &&
        m.text.trim().length > 0,
    )
    .slice(-maxItems)
    .map((m) => ({
      role: m.role,
      text: m.text.length > maxChars ? m.text.slice(0, maxChars) : m.text,
    }));
}

/**
 * Sanitizes chat messages restored from `sessionStorage`, dropping
 * incomplete streaming stubs and resetting `'applying'` actions to `'pending'`.
 */
export function sanitizeRestoredMessages(raw: unknown): CopilotMessage[] {
  if (!Array.isArray(raw)) return [];

  const sanitized: CopilotMessage[] = [];

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const candidate = item as Record<string, unknown>;

    const role = candidate.role;
    if (role !== 'user' && role !== 'model') continue;

    const text = typeof candidate.text === 'string' ? candidate.text : '';
    const rawActions = Array.isArray(candidate.proposedActions)
      ? candidate.proposedActions
      : undefined;

    const proposedActions: CopilotProposedAction[] | undefined = rawActions
      ? rawActions
          .filter(
            (a): a is Record<string, unknown> =>
              Boolean(a) &&
              typeof a === 'object' &&
              typeof (a as Record<string, unknown>).actionId === 'string' &&
              typeof (a as Record<string, unknown>).endpoint === 'string' &&
              ((a as Record<string, unknown>).method === 'PATCH' ||
                (a as Record<string, unknown>).method === 'PUT'),
          )
          .map((a) => {
            const rawStatus = a.status as CopilotProposedAction['status'];
            const status: CopilotProposedAction['status'] =
              rawStatus === 'applying'
                ? 'pending'
                : VALID_ACTION_STATUSES.has(rawStatus)
                  ? rawStatus
                  : 'pending';

            return {
              actionId: String(a.actionId),
              tool: typeof a.tool === 'string' ? a.tool : '',
              summary: typeof a.summary === 'string' ? a.summary : '',
              endpoint: String(a.endpoint),
              method: a.method as 'PATCH' | 'PUT',
              payload:
                a.payload && typeof a.payload === 'object' && !Array.isArray(a.payload)
                  ? (a.payload as Record<string, unknown>)
                  : {},
              status,
              error: typeof a.error === 'string' ? a.error : undefined,
            };
          })
      : undefined;

    const hasActions = Boolean(proposedActions && proposedActions.length > 0);
    if (role === 'model' && !text.trim() && !hasActions) {
      continue;
    }

    sanitized.push({
      id: typeof candidate.id === 'string' ? candidate.id : `restored-${sanitized.length}`,
      role,
      text,
      timestamp: typeof candidate.timestamp === 'string' ? candidate.timestamp : '',
      isError: Boolean(candidate.isError),
      failedPrompt:
        typeof candidate.failedPrompt === 'string' ? candidate.failedPrompt : undefined,
      proposedActions: hasActions ? proposedActions : undefined,
    });
  }

  return sanitized;
}

/**
 * Parses a Server-Sent Events stream from a `ReadableStreamDefaultReader`,
 * handling both `\r\n\r\n` and `\n\n` delimiters and flushing trailing bytes.
 */
export async function parseSseStream(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  onEvent: (event: CopilotSseEvent) => void,
): Promise<void> {
  const decoder = new TextDecoder();
  let buffer = '';

  const processBlock = (block: string): boolean => {
    const trimmed = block.trim();
    if (!trimmed) return false;

    const dataLines: string[] = [];
    for (const line of trimmed.split(/\r?\n/)) {
      if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trimStart());
      }
    }
    if (dataLines.length === 0) return false;

    try {
      const event = JSON.parse(dataLines.join('\n')) as CopilotSseEvent;
      onEvent(event);
      return event.type === 'done';
    } catch {
      return false;
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      buffer += decoder.decode();
      break;
    }

    buffer += decoder.decode(value, { stream: true });
    const blocks = buffer.split(/\r?\n\r?\n/);
    buffer = blocks.pop() ?? '';

    for (const block of blocks) {
      if (processBlock(block)) {
        return;
      }
    }
  }

  if (buffer.trim()) {
    const remainingBlocks = buffer.split(/\r?\n\r?\n/);
    for (const block of remainingBlocks) {
      if (processBlock(block)) {
        return;
      }
    }
  }
}
