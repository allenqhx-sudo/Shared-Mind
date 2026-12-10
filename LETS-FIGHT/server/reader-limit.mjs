export function retrySeconds(header, now = Date.now()) {
  const value = (header || "").trim();
  const date = /^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} [A-Za-z]{3} \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(value);
  const seconds = /^\d{1,10}$/.test(value) ? Number(value) : date ? Math.ceil((Date.parse(value) - now) / 1000) : NaN;
  return Number.isFinite(seconds) && seconds > 0 ? seconds : undefined;
}

export function readError(status, code, message, retry) {
  return Object.assign(new Error(message), {status, code, retry});
}

export async function boundedJSON(message, limit, signal, invalid) {
  const reader = message.body?.getReader();
  if (!reader) throw invalid;
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener("abort", cancel, {once:true});
  let text = "", size = 0;
  const decoder = new TextDecoder();
  try {
    if (Number(message.headers.get("Content-Length")) > limit) {
      cancel(); throw readError(413, "document_too_large", "The request or page exceeds the size limit.");
    }
    while (!signal.aborted) {
      const {done,value} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) { cancel(); throw readError(413, "document_too_large", "The request or page exceeds the size limit."); }
      text += decoder.decode(value, {stream:true});
    }
    if (signal.aborted) throw signal.reason;
    try { return JSON.parse(text + decoder.decode()); }
    catch { throw invalid; }
  } finally {
    signal.removeEventListener("abort",cancel);
    reader.releaseLock();
  }
}
