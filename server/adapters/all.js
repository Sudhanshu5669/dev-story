// Register every built-in adapter. Import this once (the runner does) before adapterFor().
import { registerAdapter } from './index.js';
import { claudeAdapter } from './claude.js';
import { codexAdapter } from './codex.js';
import { geminiAdapter } from './gemini.js';
import { agyAdapter } from './agy.js';

for (const a of [claudeAdapter, codexAdapter, geminiAdapter, agyAdapter]) registerAdapter(a);

export { claudeAdapter, codexAdapter, geminiAdapter, agyAdapter };
