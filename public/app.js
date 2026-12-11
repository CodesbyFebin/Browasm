import { boot } from './core.js';
import { viewDashboard, viewLibrary, viewFlagship, viewBuilder, viewWasm, viewStore, viewExport } from './views-factory.js';
import { viewWorkloads, viewK8s, viewReceipts, viewSelftest, viewAgents, viewReleases } from './views-runtime.js';
import { viewChat, viewModels, viewPromptLab } from './views-ai.js';
import { viewGuide, viewAnalytics, viewTeam, viewSettings, viewStackLab, viewResources } from './views-workspace.js';

const VIEWS = [
  { id: 'dashboard', label: 'Dashboard', glyph: '▤', group: 'FACTORY', fn: viewDashboard },
  { id: 'templates', label: 'Templates', glyph: '◫', group: 'FACTORY', fn: viewLibrary },
  { id: 'flagship', label: 'Flagship 50', glyph: '✦', group: 'FACTORY', fn: viewFlagship },
  { id: 'builder', label: 'Builder studio', glyph: '⚒', group: 'FACTORY', fn: viewBuilder },
  { id: 'wasm', label: 'WASM lab', glyph: '⬡', group: 'FACTORY', fn: viewWasm },
  { id: 'store', label: 'Components', glyph: '▦', group: 'FACTORY', fn: viewStore },
  { id: 'export', label: 'Export & bundle', glyph: '⤓', group: 'FACTORY', fn: viewExport },
  { id: 'workloads', label: 'Multi-VM control', glyph: '⚙', group: 'RUNTIME', fn: viewWorkloads },
  { id: 'k8s', label: 'Kubernetes', glyph: '⌗', group: 'RUNTIME', fn: viewK8s },
  { id: 'agents', label: 'Agent jobs', glyph: '◍', group: 'RUNTIME', fn: viewAgents },
  { id: 'releases', label: 'Releases', glyph: '⤴', group: 'RUNTIME', fn: viewReleases },
  { id: 'receipts', label: 'Provenance', glyph: '⛓', group: 'RUNTIME', fn: viewReceipts },
  { id: 'selftest', label: 'Tests & CI', glyph: '✓', group: 'RUNTIME', fn: viewSelftest },
  { id: 'chat', label: 'Chat workspace', glyph: '◍', group: 'AI', fn: viewChat },
  { id: 'models', label: 'Model library', glyph: '◈', group: 'AI', fn: viewModels },
  { id: 'promptlab', label: 'Prompt lab', glyph: '⌘', group: 'AI', fn: viewPromptLab },
  { id: 'analytics', label: 'Analytics', glyph: '◫', group: 'WORKSPACE', fn: viewAnalytics },
  { id: 'team', label: 'Team', glyph: '◍', group: 'WORKSPACE', fn: viewTeam },
  { id: 'settings', label: 'Settings', glyph: '⚙', group: 'WORKSPACE', fn: viewSettings },
  { id: 'stacklab', label: 'Full-stack lab', glyph: '⧉', group: 'DEVTOOLS', fn: viewStackLab },
  { id: 'resources', label: 'WASM resources', glyph: '⌸', group: 'DEVTOOLS', fn: viewResources },
  { id: 'guide', label: 'Run guide', glyph: '?', group: 'DEVTOOLS', fn: viewGuide },
];

void boot(VIEWS);
