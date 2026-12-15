// Invented rates for comparing two scenarios. No vendor price feed.
export const exampleCards = {
  baseline: {
    input: '2.50',
    cacheRead: '0.25',
    cacheWrite: '3.00',
    output: '10',
    reasoning: '10',
    toolInput: '2.50',
  },
  alternative: {
    input: '1.80',
    cacheRead: '0.50',
    cacheWrite: '2.25',
    output: '6',
    reasoning: '6',
    toolInput: '1.80',
  },
};
export const examples = {
  codex:
    '{"type":"thread.started","thread_id":"synthetic-thread"}\n{"type":"turn.completed","usage":{"input_tokens":150000,"cached_input_tokens":92000,"cache_write_input_tokens":14000,"output_tokens":21000,"reasoning_output_tokens":8000}}\n{"type":"turn.completed","usage":{"input_tokens":78000,"cached_input_tokens":52000,"cache_write_input_tokens":2000,"output_tokens":16000,"reasoning_output_tokens":6500}}',
  claude:
    '{"type":"assistant","message":{"usage":{"input_tokens":60000,"output_tokens":7000}}}\n{"type":"result","uuid":"synthetic-result-1","usage":{"input_tokens":83000,"cache_read_input_tokens":144000,"cache_creation_input_tokens":20000,"output_tokens":27000},"modelUsage":{"sample-agent":{"inputTokens":83000,"outputTokens":27000}}}',
  gemini:
    '{"session_id":"synthetic-session","stats":{"models":{"sample-fast":{"tokens":{"prompt":175000,"input":45000,"cached":130000,"candidates":22000,"thoughts":7000,"tool":4000,"total":208000}},"sample-small":{"tokens":{"prompt":36000,"input":26000,"cached":10000,"candidates":4000,"thoughts":2000,"tool":0,"total":42000}}}}}',
  grok: '{"stopReason":"end_turn","requestId":"sample-1","usage":{"input_tokens":96000,"cache_read_input_tokens":155000,"cache_creation_input_tokens":0,"output_tokens":39000,"reasoning_tokens":15000,"total_tokens":290000}}\n{"stopReason":"end_turn","requestId":"sample-1","usage":{"input_tokens":96000,"cache_read_input_tokens":155000,"cache_creation_input_tokens":0,"output_tokens":39000,"reasoning_tokens":15000,"total_tokens":290000}}',
};
