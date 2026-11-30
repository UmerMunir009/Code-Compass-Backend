/**
 * Reads a Server-Sent Events byte stream and yields the payload of each event.
 *
 * Bytes arrive in arbitrary chunks, so one network chunk can contain half an event or
 * several events. We keep a text buffer and only emit once a blank line ("\n\n")
 * marks the end of an event.
 */
export async function* readSseData(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const events = buffer.split(/\r?\n\r?\n/);
      buffer = events.pop() ?? ''; // the last piece may be an unfinished event

      for (const event of events) {
        const data = extractData(event);
        if (data) yield data;
      }
    }

    // Flush whatever is left if the server closed without a trailing blank line.
    const tail = extractData(buffer);
    if (tail) yield tail;
  } finally {
    // Runs on normal end, on error and when the consumer stops early.
    // Cancelling closes the connection to the provider.
    await reader.cancel().catch(() => undefined);
  }
}

function extractData(rawEvent: string): string {
  return rawEvent
    .split(/\r?\n/)
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trimStart())
    .join('\n');
}
