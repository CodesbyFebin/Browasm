export const repository = 'https://github.com/CodesbyFebin/Browasm-WASM-Browser-Factory';
const issues = repository + '/issues';
const discover = [
  ['/docs', 'Documentation'], ['/api-docs', 'API reference'], ['/learn/mcp-server', 'MCP integration'],
  ['/urls', 'URL directory'], ['/seo', 'SEO audit'],
];
const project = [
  ['/about', 'About'], ['/status', 'Status'], ['/changelog', 'Changelog'],
  ['/open-source', 'Open source'], ['/submit', 'Submit a contribution'], ['/contact', 'Contact'],
];
const docs = [['/docs/how-to', 'How-to guides'], ['/docs/tutorials', 'Tutorials'], ['/docs/crawlers-and-llms', 'Crawlers and LLMs']];
export const machineLinks = [
  ['/robots.txt', 'Crawler policy'], ['/sitemap.xml', 'XML sitemap'],
  ['/llms.txt', 'Curated LLM index'], ['/llms-full.txt', 'Full documentation corpus'],
  ['/catalog/intents.json', 'Write intent catalog'], ['/catalog/reads.json', 'Read catalog'],
  ['/catalog/errors.json', 'Error catalog'], ['/code/index.json', 'Source index'],
  ['/code/search.json?q=wasm', 'Search code'], ['/robots.ts', 'Crawler generator source'],
  ['/sitemap.ts', 'Sitemap generator source'],
];

// The same content records drive HTML, Markdown, the URL directory, and the sitemap.
const entries = [
  ['/about', 'About Browasm', 'Browasm is a local-first workshop for designing browser configurations and testing WebAssembly.', [
    ['Build a browser concept', 'Choose a template, save a build, attach notes and bookmarks, and export a checksummed snapshot.'],
    ['Run small WASM experiments', 'The WASM lab measures bundled arithmetic modules in your browser. Kubernetes manifests describe workloads for an external cluster.'],
  ], project, 'AboutPage'],
  ['/contact', 'Contact', 'Find the right way to contact the Browasm project about bugs, documentation, and security concerns.', [
    ['Bugs and questions', 'Use the GitHub issue tracker and include your Browasm revision, Node version, and steps that reproduce the problem.'],
    ['Sensitive reports', 'Use the private reporting channel listed by the repository on GitHub when available. Keep tokens, transcripts, and workspace databases out of public issues.'],
  ], [[issues, 'Open the issue tracker'], ['/security', 'Security reporting']], 'ContactPage'],
  ['/privacy', 'Privacy', 'See which information a Browasm instance stores and when a chat may contact an external provider.', [
    ['Workspace data', 'The instance stores builds, notes, bookmarks, transcripts, settings, and receipts in SQLite. The operator controls access and backups.'],
    ['Hosted inference', 'When the operator enables Z.ai, the current prompt and up to 12 prior chat messages are sent to the configured provider. Ollama mode uses the configured loopback service.'],
  ], [['/security', 'Security boundaries'], ['/dpa', 'Data processing']],
  ],
  ['/terms', 'Terms and usage', 'Find Browasm’s software license and understand the scope of the workspace and its exports.', [
    ['Software license', 'Browasm is published under the MIT license. Vendored projects have their own licenses.'],
    ['Exports and deployment', 'Project exports are configuration records. Review generated files, image references, and cluster settings before use. This page describes the software and makes no hosted service commitments.'],
  ], [['/open-source', 'License and source'], ['/sla', 'Service availability']]],
  ['/cookies', 'Cookies', 'Understand the storage behavior of Browasm’s public documentation and workspace.', [
    ['Documentation pages', 'Browasm does not set cookies or add third-party tracking scripts to these pages. The operator’s proxy or hosting service may have a separate policy.'],
    ['Workspace preferences', 'The app stores saved preferences in the workspace database. Session handling added by a deployment proxy belongs to that deployment.'],
  ], [['/privacy', 'Privacy and data']]],
  ['/security', 'Security', 'Review Browasm’s network, API and integrity boundaries and the security reporting path.', [
    ['API access', 'Browasm validates the request Host and checks Origin on writes. An operator can configure a bearer token for the workspace API. Public documentation serves a fixed set of source examples and reads no workspace records.'],
    ['Integrity records', 'Canonical checksums and the receipt chain detect local changes. They provide no external signature or attestation.'],
    ['Reporting', 'Report suspicious behavior privately through the project’s repository when that option is available. Include a version and a minimal, sanitized description.'],
  ], [[repository + '/security', 'GitHub security page'], ['/cert-in-policy', 'Incident reporting policy']]],
  ['/status', 'Status', 'Open Browasm’s built-in health and diagnostic endpoints for the current instance.', [
    ['Instance health', 'The workspace health endpoint reports process availability and the configured inference mode. It may require your instance API token.'],
    ['Diagnostics', 'The workspace runs a set of local self-checks on demand. This page does not report historical uptime or third-party provider status.'],
  ], [['/api/health', 'Instance health JSON'], ['/#selftest', 'Run workspace diagnostics']]],
  ['/changelog', 'Changelog', 'Review Browasm’s source history and the workspace capabilities shipped in the 2.1 runtime.', [
    ['Unified workspace', 'The 2.1 runtime combines the template builder, WASM lab, workloads, provenance, and local workspace views.'],
    ['Chat providers', 'The runtime supports opted-in Z.ai and loopback Ollama alongside the deterministic stub. Assistant messages record their provider.'],
  ], [[repository + '/commits/main/', 'Commit history'], [repository + '/releases', 'Release tags']]],
  ['/submit', 'Submit a contribution', 'Suggest a browser template, component, source, or documentation improvement for Browasm.', [
    ['Prepare the proposal', 'Include what the proposal does, relevant upstream links, and license information for any copied materials. For a template, explain the user workflow and how it differs from existing concepts.'],
    ['Send it for review', 'Open a GitHub issue with the proposal or a pull request with a targeted change. Use the project’s editorial criteria to describe the capability accurately.'],
  ], [[issues + '/new', 'Open a submission issue'], ['/editorial-policy', 'Editorial criteria']]],
  ['/editorial-policy', 'Editorial policy', 'Learn how Browasm describes templates, code examples, source pins, and capability states.', [
    ['Describe observable behavior', 'Label functionality real, simulated, or absent. Identify references and placeholders where they appear.'],
    ['Document provenance', 'Reference upstream projects by URL and include license and version information when known. State who operates any external service discussed in an example.'],
  ], [['/submit', 'Submit a contribution'], ['/open-source', 'Source and licenses']]],
  ['/dpa', 'Data processing', 'Identify the data and subprocessors to review before operating a shared Browasm deployment.', [
    ['Deployment responsibility', 'A self-hosted instance is operated by the person or organization that deploys it. That operator chooses hosting, API access, backups, and inference configuration.'],
    ['Provider review', 'Review the policies of the chosen hosting and inference providers before adding personal data. Any contractual data processing terms belong to the operator’s agreements.'],
  ], [['/privacy', 'Data flow'], ['/contact', 'Project contact']]],
  ['/sla', 'Service availability', 'Understand the operational scope of a Browasm instance and where to check its health.', [
    ['Deployment scope', 'Browasm is self-hosted software. Uptime, incident response, and support arrangements depend on the operator and their providers.'],
    ['Monitoring', 'Use the container health probe or the instance health endpoint to monitor your deployment. Local self-tests verify app behavior at the moment they run.'],
  ], [['/status', 'Instance status'], ['/docs/how-to', 'Deployment configuration']]],
  ['/cert-in-policy', 'CERT-In and incident reporting', 'Find Browasm’s incident reporting guidance for operators reviewing CERT-In obligations.', [
    ['Record and escalate', 'Handle an incident through the organization operating the affected deployment. Preserve relevant event times and sanitized diagnostics and use the organization’s incident response process.'],
    ['Official guidance', 'Operators in India can consult CERT-In’s official site for current reporting directions and contacts. Browasm does not file incident reports or certify a deployment’s compliance.'],
  ], [['https://www.cert-in.org.in/', 'CERT-In official site'], ['/security', 'Report a Browasm security issue']]],
  ['/open-source', 'Open source', 'Find the Browasm repository, MIT license, upstream dependencies, and public source index.', [
    ['Project sources', 'The repository contains the Node runtime and browser modules. A clean checkout runs with Node 22.13 or newer and no npm dependencies.'],
    ['Pinned upstream projects', 'The source catalog records each upstream repository and revision. Review the individual license before redistributing upstream material.'],
  ], [[repository, 'Browasm repository'], [repository + '/blob/main/LICENSE', 'MIT license'], ['/code/index.json', 'Public source index']]],
  ['/partners', 'Partners', 'Understand how to propose an integration or a collaboration with the Browasm project.', [
    ['Integration proposals', 'Explain the workflow your integration enables, what data it needs, and which actions remain under operator control.'],
    ['Project references', 'Upstream projects listed in the source catalog are referenced dependencies or examples. A listing does not establish a partnership.'],
  ], [['/submit', 'Propose an integration'], ['/learn/mcp-server', 'MCP adapter outline']]],
  ['/press', 'Press', 'Find an accurate project description and source links for coverage of Browasm.', [
    ['Project summary', 'Browasm is a local-first design workspace for browser concepts, with a WASM lab, project exports, and a provenance chain.'],
    ['Screenshots and attribution', 'Use a demo workspace without private data when producing screenshots. Cite the source repository and tested version.'],
  ], [[repository, 'Source repository'], ['/contact', 'Project contact']]],
  ['/careers', 'Careers and contributions', 'Learn how to contribute to Browasm and where the project posts active work.', [
    ['Open-source work', 'Browse repository issues for work that needs reproduction, documentation, or implementation. Check existing pull requests before starting a larger contribution.'],
    ['Employment listings', 'The project does not publish a hiring feed. This page links to the public contribution workflow.'],
  ], [[issues, 'Browse project issues'], ['/submit', 'Contribution guide']]],
  ['/api-docs', 'API reference', 'Browse Browasm’s live API route inventory, workspace read operations, write intents, and error codes.', [
    ['Workspace API', 'Routes under /api use JSON. Configure a bearer token when operating outside a trusted local environment. Mutations use JSON request bodies where required and write receipts.'],
    ['Machine-readable catalogs', 'The read and intent catalogs come from the same routes registered by the live server. Placeholders such as :id must be replaced with IDs from your workspace. Catalog entries do not expose stored records.'],
  ], machineLinks],
  ['/learn/mcp-server', 'MCP integration guide', 'Learn how an external MCP adapter can use Browasm’s route catalog and API.', [
    ['Discover operations', 'Read GET /catalog/reads.json for queries and GET /catalog/intents.json for mutations. An adapter can map approved operations to MCP tools with its own input schemas.'],
    ['Authorize each operation', 'Keep API credentials in the adapter environment and audit which routes it can call. Choose an explicit tool allowlist and obtain approval for destructive changes.'],
    ['Integration boundary', 'Browasm exposes HTTP endpoints and a downloadable catalog. This build does not run an MCP server or include BlockTick’s SDK.'],
  ], [['/catalog/intents.json', 'Read the intent catalog'], ['/docs/how-to', 'API setup examples']]],
  ['/urls', 'URL directory', 'Use this directory to open each public Browasm page, documentation guide, and machine-readable resource.', [
    ['Browsable and machine-readable', 'Use the links below to navigate public material. Workspace views remain available from the application menu.'],
  ], machineLinks, 'CollectionPage'],
  ['/docs', 'Browasm documentation', 'Start with Browasm’s browser design workflow, API examples, and crawler documentation.', [
    ['Get started', 'Launch with npm start on Node 22.13 or later. Open the workspace, choose a template, and save a project.'],
    ['Find a guide', 'Pick a how-to for a specific action, a tutorial for a complete workflow, or the crawler guide to prepare a public documentation deployment.'],
  ], docs, 'CollectionPage'],
  ['/docs/how-to', 'Browasm how-to guides', 'Learn to start Browasm, discover its API operations, and export a checksummed build.', [
    ['Start the workspace', 'Run npm start and use the printed URL. Configure BROWASM_DB to choose the SQLite file and BROWASM_API_TOKEN if the workspace API needs bearer authentication.'],
    ['List write intents from the terminal', 'Use the live HTTP catalog to list tool candidates and read the example for calling authenticated workspace routes.',
      'curl --fail http://127.0.0.1:4173/catalog/intents.json'],
    ['List tool candidates in Python', 'A client can list Browasm’s write intents using the standard library. The example returns descriptions only.',
      'import json\nfrom urllib.request import urlopen\n\ndef list_tools(base_url):\n    with urlopen(base_url + "/catalog/intents.json", timeout=5) as response:\n        return json.load(response)["intents"]\n\nprint(list_tools("http://127.0.0.1:4173"))'],
  ], [['/api-docs', 'Full API reference'], ['/code/index.json', 'Example index']]],
  ['/docs/tutorials', 'Browasm tutorials', 'Follow a complete browser build and check the result using Browasm’s local diagnostics.', [
    ['Create and export a build', 'Open Templates, select a concept, and customize it in Builder Studio. Save a build, add notes, and download the export from Export & bundle.'],
    ['Read the result', 'Verify the checksum in the export view. Open Provenance to inspect the write receipts and Tests & CI to run local diagnostics.'],
    ['Try WebAssembly', 'Open WASM Lab, select a bundled arithmetic module, and run it with sample operands. Compare the measured timings across runs on the same device.'],
  ], [['/#templates', 'Open Templates'], ['/#wasm', 'Open WASM Lab'], ['/#selftest', 'Run diagnostics']]],
  ['/docs/crawlers-and-llms', 'Crawlers and LLMs', 'Configure public Browasm documentation and find the sitemap, crawler policy, and Markdown corpus.', [
    ['Publish documentation', 'Set BROWASM_PUBLIC_ORIGIN to the public HTTPS origin and include it in BROWASM_ORIGINS. Reverse proxy that origin to the app, then check that the sitemap and canonical URLs agree.'],
    ['Crawler directives', 'The default policy blocks crawling until an HTTPS public origin is configured. The public policy permits documentation. Workspace pages carry noindex, and API and raw-source paths have crawler exclusions. Google-Extended is the official product token.'],
    ['GitHub Pages subpaths', 'On a GitHub Pages project URL, the project robots.txt is informational. Crawlers look at the root of the hostname for policy. The project sitemap can still be submitted explicitly.'],
    ['Use Markdown and catalogs', 'The curated LLM index links to the main guides. The full corpus contains the public text. Catalog entries describe API contracts and contain no project or chat data.'],
  ], machineLinks],
  ['/seo', 'SEO audit', 'Audit public Browasm pages for metadata, content structure, internal links, and crawl readiness.', [
    ['Choose a public page', 'The audit checks pages on this instance. Field performance, backlink coverage, and indexing status require data from their respective services.'],
  ], [['/docs/crawlers-and-llms', 'Crawler setup'], ['/urls', 'Browse public pages']]],
];

export const pages = new Map(entries.map(([path, title, description, sections, links, type]) =>
  [path, { path, title, description, sections, links, type: type ?? 'WebPage' }]));

export const siteNav = [...discover, ['/about', 'About']];
export const getMarkdownPath = path => path === '/docs' ? '/llms.mdx/docs/index/content.md' : '/llms.mdx' + path + '/content.md';
