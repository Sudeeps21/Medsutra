interface NodeRequestLike {
  method?: string;
  body?: unknown;
  on?: (event: string, cb: (chunk?: unknown) => void) => void;
}

interface NodeResponseLike {
  status: (code: number) => NodeResponseLike;
  json: (body: unknown) => void;
}

interface LLMRequestBody {
  system?: string;
  user?: string;
  json?: boolean;
}

async function handleCore(body: LLMRequestBody): Promise<{ status: number; payload: unknown }> {
  const { system = '', user = '', json = false } = body;
  const apiKey = process.env.LLM_API_KEY;
  const baseUrl = (process.env.LLM_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
  const model = process.env.LLM_MODEL || 'gpt-4o-mini';

  if (!apiKey) {
    return { status: 503, payload: { error: 'LLM_API_KEY is not configured on the server' } };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);

  try {
    const upstream = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0,
        ...(json ? { response_format: { type: 'json_object' } } : {}),
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      }),
      signal: controller.signal,
    });

    if (!upstream.ok) {
      const errText = await upstream.text().catch(() => '');
      return {
        status: upstream.status,
        payload: { error: `Upstream LLM error (${upstream.status})`, detail: errText.slice(0, 300) },
      };
    }

    const data = (await upstream.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = data.choices?.[0]?.message?.content ?? '';
    return { status: 200, payload: { content } };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return { status: 504, payload: { error: 'LLM request timed out after 12s' } };
    }
    return {
      status: 502,
      payload: { error: err instanceof Error ? err.message : 'LLM proxy failure' },
    };
  } finally {
    clearTimeout(timeout);
  }
}

export default async function handler(
  req: Request | NodeRequestLike,
  res?: NodeResponseLike
): Promise<Response | void> {
  if (typeof Request !== 'undefined' && req instanceof Request) {
    if (req.method !== 'POST') {
      return new Response(JSON.stringify({ error: 'Method not allowed' }), {
        status: 405,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    const body = (await req.json().catch(() => ({}))) as LLMRequestBody;
    const { status, payload } = await handleCore(body);
    return new Response(JSON.stringify(payload), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const nodeReq = req as NodeRequestLike;
  if (!res) return;

  if (nodeReq.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  let body: LLMRequestBody = {};
  if (nodeReq.body && typeof nodeReq.body === 'object') {
    body = nodeReq.body as LLMRequestBody;
  } else if (typeof nodeReq.body === 'string') {
    body = JSON.parse(nodeReq.body) as LLMRequestBody;
  } else if (typeof nodeReq.on === 'function') {
    const raw = await new Promise<string>((resolve) => {
      const chunks: string[] = [];
      nodeReq.on!('data', (c) => chunks.push(String(c ?? '')));
      nodeReq.on!('end', () => resolve(chunks.join('')));
    });
    if (raw) body = JSON.parse(raw) as LLMRequestBody;
  }

  const { status, payload } = await handleCore(body);
  res.status(status).json(payload);
}
