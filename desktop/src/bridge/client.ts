import { BridgeRefusal, BridgeUnreadable } from "./contracts";
import type { BridgeClient, BridgeTransport, DeclineReason, SamplePreparation, SampleFrame, SurfaceName, SurfaceParameters, SurfaceReadResult } from "./contracts";

// The frame's words, read off the reply that opened the sample vault. Every
// field must be there and be a sentence: a frame drawn with a blank line in it
// would be a frame that says less than it promises, and a shell filling that
// blank in would be writing the sentence the pack ships. A reply this cannot
// read gets no frame, and the caller treats a missing frame as a refusal.
function sampleFrame(result: unknown): SampleFrame | null {
  if (typeof result !== "object" || result === null) return null;
  const frame = (result as { frame?: unknown }).frame;
  if (typeof frame !== "object" || frame === null) return null;
  const said = frame as { title?: unknown; detail?: unknown; leave?: unknown };
  if (typeof said.title !== "string" || !said.title.trim()) return null;
  if (typeof said.detail !== "string" || !said.detail.trim()) return null;
  if (typeof said.leave !== "string" || !said.leave.trim()) return null;
  return { title: said.title, detail: said.detail, leave: said.leave };
}

const SAMPLE_TOTALS: Record<string, number> = { "starter-h1-2021-v1": 17, "five-year-life-v1": 794 };

function samplePayload(sampleVersion?: string): Record<string, unknown> {
  return sampleVersion ? { sample_version: sampleVersion } : {};
}

function samplePreparation(result: unknown): SamplePreparation {
  const operation = "bridge.sample.status";
  if (typeof result !== "object" || result === null || Array.isArray(result)) throw new BridgeUnreadable(operation);
  const value = result as Record<string, unknown>;
  const fields = ["state", "sample_version", "completed_documents", "total_documents", "posted_documents", "held_documents", "phase", "message"];
  const total = SAMPLE_TOTALS[String(value.sample_version)];
  if (Object.keys(value).length !== fields.length || !fields.every((field) => Object.hasOwn(value, field)) || total === undefined || value.total_documents !== total) throw new BridgeUnreadable(operation);
  if (!["completed_documents", "posted_documents", "held_documents"].every((field) => typeof value[field] === "number" && Number.isSafeInteger(value[field]) && value[field] >= 0 && value[field] <= total)) throw new BridgeUnreadable(operation);
  if (typeof value.message !== "string" || value.message.length > 1000) throw new BridgeUnreadable(operation);
  const preparing = value.state === "preparing" && ["validating", "capturing", "checking"].includes(String(value.phase));
  const ready = value.state === "ready" && value.phase === "ready" && value.completed_documents === total;
  const failed = value.state === "failed" && value.phase === "failed";
  if (!preparing && !ready && !failed) throw new BridgeUnreadable(operation);
  return value as SamplePreparation;
}

export function createHostBridgeClient(transport: BridgeTransport): BridgeClient {
  let requestNumber = 0;
  // Protocol 2 requires the atomic priority bundle. Missing capability
  // metadata is not permission to reconstruct it from a legacy projection;
  // an older host will refuse the request and the UI will show unavailable.
  let priorityBundleSupported = true;
  async function request<T>(operation: string, payload: Record<string, unknown>): Promise<T> {
    const requestId = `desktop-${++requestNumber}`;
    const response = await transport.request<T>({ requestId, operation, payload });
    // Three unlike failures, kept apart: a sidecar that answered and said no,
    // a sidecar that answered and sent nothing to read, and a sidecar that
    // could not be reached. Only the last is a rejected transport call, and
    // only it is a request that never arrived.
    if (!response.ok) throw new BridgeRefusal(response.error?.code ?? "", response.error?.message ?? "");
    if (response.result === undefined) throw new BridgeUnreadable(operation);
    return response.result;
  }
  function read(surface: SurfaceName, parameters: SurfaceParameters = {}): Promise<SurfaceReadResult> {
    return request("viva.surface.read", { surface, parameters, job_id: `desktop-${surface}-${requestNumber + 1}` });
  }
  return {
    openVault: async (vaultDirectory, passphrase, create) => {
      const opened = await request<{ surfaces?: unknown; priority_reads?: unknown }>("bridge.open_vault", { vault_directory: vaultDirectory, passphrase, create });
      if (Array.isArray(opened.priority_reads) || Array.isArray(opened.surfaces)) {
        priorityBundleSupported = (Array.isArray(opened.priority_reads) && opened.priority_reads.includes("overview_accounts")) || (Array.isArray(opened.surfaces) && opened.surfaces.includes("overview_accounts"));
      }
    },
    ...(transport.openRememberedVault ? { openRememberedVault: transport.openRememberedVault } : {}),
    ...(transport.closeVault ? { closeVault: transport.closeVault } : {}),
    ...(transport.rememberVault ? { rememberVault: transport.rememberVault } : {}),
    prepareSampleVault: async (sampleVersion) => samplePreparation(await request("bridge.sample.prepare", samplePayload(sampleVersion))),
    readSamplePreparation: async (sampleVersion) => samplePreparation(await request("bridge.sample.status", samplePayload(sampleVersion))),
    openSampleVault: async (sampleVersion) => {
      const opened = await request<{ surfaces?: unknown; priority_reads?: unknown }>("bridge.open_demo_vault", samplePayload(sampleVersion));
      if (Array.isArray(opened.priority_reads) || Array.isArray(opened.surfaces)) {
        priorityBundleSupported = (Array.isArray(opened.priority_reads) && opened.priority_reads.includes("overview_accounts")) || (Array.isArray(opened.surfaces) && opened.surfaces.includes("overview_accounts"));
      }
      return sampleFrame(opened);
    },
    ...(transport.pickBackupSavePath ? { pickBackupSavePath: transport.pickBackupSavePath } : {}),
    ...(transport.pickVaultDirectory ? { pickVaultDirectory: transport.pickVaultDirectory } : {}),
    ...(transport.pickDocumentPaths ? { pickDocumentPaths: transport.pickDocumentPaths } : {}),
    ...(transport.pickMultipleDocumentPaths ? { pickMultipleDocumentPaths: transport.pickMultipleDocumentPaths } : {}),
    ...(transport.subscribeToDroppedPaths ? { subscribeToDroppedPaths: transport.subscribeToDroppedPaths } : {}),
    ...(transport.subscribeToDragHover ? { subscribeToDragHover: transport.subscribeToDragHover } : {}),
    ...(transport.subscribeToJobProgress ? { subscribeToJobProgress: transport.subscribeToJobProgress } : {}),
    readOverview: (parameters) => read("overview", parameters),
    readOverviewAccounts: async (refresh = false) => {
      if (!priorityBundleSupported) throw new BridgeUnreadable("overview_accounts");
      return read("overview_accounts", refresh ? { refresh: 1 } : {});
    },
    readFinancialBody: (parameters) => read("financial_body", parameters),
    readSpending: (parameters) => read("spending", parameters),
    readDocuments: (parameters = { contract_version: "documents-page-v1" }) => read("documents", parameters),
    readDocumentPreview: (documentId, page) => request("viva.documents.preview.read", { document_id: documentId, page }),
    readConversation: (parameters) => read("conversation", parameters),
    readReview: (parameters) => read("review", parameters),
    readJobs: () => read("jobs"),
    readTrust: () => read("trust"),
    readActivity: (parameters) => read("activity", parameters),
    readAccountLedger: (accountId, cursor, limit) => read("account_ledger", {
      account_id: accountId,
      ...(cursor ? { cursor } : {}),
      ...(limit !== undefined ? { limit } : {}),
    }),
    readPlans: () => read("plans"),
    draftPlan: (payload) => request("viva.plans.draft", payload),
    proposePlan: (payload) => request("viva.plans.propose", payload),
    confirmPlan: (proposalId) => request("viva.plans.confirm", { proposal_id: proposalId }),
    declinePlan: (proposalId) => request("viva.plans.decline", { proposal_id: proposalId }),
    setAsideFinding: (findingId: string) => request("viva.overview.set_aside_finding", { finding_id: findingId }),
    assignActivityCategory: (movementKey: string, categoryId: string) => request("viva.activity.assign_category", { movement_key: movementKey, category_id: categoryId }),
    assignActivityClassification: (movementIds: readonly string[], categoryId: string, subcategoryId: string) => request("viva.activity.assign_classification", { movement_ids: [...movementIds], category_id: categoryId, subcategory_id: subcategoryId }),
    assignActivityMeaning: (movementKey: string, meaning: string, counterparty: string) => request("viva.activity.assign_meaning", { movement_key: movementKey, meaning, counterparty }),
    replaceActivityTags: (movementKey: string, tagIds: readonly string[]) => request("viva.activity.replace_tags", { movement_key: movementKey, tag_ids: [...tagIds] }),
    addActivityTags: (movementIds: readonly string[], tagIds: readonly string[]) => request("viva.activity.add_tags", { movement_ids: [...movementIds], tag_ids: [...tagIds] }),
    removeActivityTags: (movementIds: readonly string[], tagIds: readonly string[]) => request("viva.activity.remove_tags", { movement_ids: [...movementIds], tag_ids: [...tagIds] }),
    confirmActivityTransfer: (movementKey: string, counterpartKey: string) => request("viva.activity.confirm_transfer", { movement_key: movementKey, counterpart_key: counterpartKey }),
    rejectActivityTransfer: (movementKey: string) => request("viva.activity.reject_transfer", { movement_key: movementKey }),
    unlinkActivityTransfer: (movementKey: string, counterpartKey: string) => request("viva.activity.unlink_transfer", { movement_key: movementKey, counterpart_key: counterpartKey }),
    handshake: () => request("bridge.handshake", {}),
    readCapabilities: () => request("viva.surface.capabilities", {}),
    cancelJob: (jobId: string) => request("viva.documents.cancel", { job_id: jobId }),
    rescanDocuments: () => request("viva.documents.rescan", {}),
    readLifecycle: () => request("viva.lifecycle.read", {}),
    readSettings: () => request("viva.settings.read", {}),
    proposeSettings: (kind, fields) => request("viva.settings.propose", { kind, ...fields }),
    confirmSettings: (kind, fields, digest, key) => request("viva.settings.confirm", { kind, ...fields, digest, ...(key ? { key } : {}) }),
    runMaintenance: (spend: boolean) => request("viva.maintenance.run", { spend }),
    writeDiagnostic: (file: string) => request("viva.maintenance.diagnose", { file }),
    exportVault: (archive: string) => request("viva.vault.export", { archive }),
    restoreVault: (archive: string, directory: string, passphrase: string) => request("viva.vault.restore", { archive, directory, passphrase }),
    askViva: (question: string, mirrored: boolean, planRequest = false, contextMode?: import("../surface/types").AskContextMode, movementIds?: readonly string[], continuationRecovery?: import("../surface/types").ContinuationRecovery) => request("viva.conversation.ask", { question, mirrored, plan_request: planRequest, ...(contextMode ? { context_mode: contextMode } : {}), ...(movementIds?.length ? { movement_ids: [...movementIds] } : {}), ...(continuationRecovery ? { continuation_recovery: continuationRecovery } : {}) }),
    undoAccountingCorrection: (correctionId: string) => request("viva.conversation.ask", { question: "Undo accounting correction", mirrored: true, undo_correction_id: correctionId }),
    readAccounting: (start: string, end: string) => read("accounting", { start, end }),
    answerQuestion: (questionId: string, said: string) => request("viva.conversation.answer", { question_id: questionId, said }),
    confirmProposal: (proposalId: string, said: string, asked: string) => request("viva.conversation.confirm", { proposal_id: proposalId, said, asked }),
    declineQuestion: (questionId, reason: DeclineReason) => request("viva.conversation.decline", { question_id: questionId, reason }),
    // The payload is the path and nothing else. A job identity is the
    // sidecar's to mint, so this side never sends one and the field set alone
    // refuses one that was sent.
    uploadDocument: (path: string) => request("viva.documents.upload", { path }),
    readRetainedDocuments: (documents: readonly { documentId: string; confirmationToken: string }[]) => request("viva.documents.upload_many", { retained_documents: documents.map((document) => ({ document_id: document.documentId, confirmation_token: document.confirmationToken })), confirm_reading: true }),
    enqueueDocumentImport: (paths: readonly string[]) => request("viva.documents.upload_many", { queue_paths: [...paths] }),
    listDocumentImports: () => request("viva.documents.imports.read", { list_sessions: true }),
    inspectDocumentImport: (sessionId: string) => request("viva.documents.imports.read", { session_id: sessionId, inspect: true }),
    resumeDocumentImport: (sessionId: string) => request("viva.documents.upload_many", { session_id: sessionId, resume: true }),
    uploadDocuments: (paths: readonly string[]) => request("viva.documents.upload_many", { paths: [...paths] }),
    recoverDocument: (jobId: string) => request("viva.documents.recover", { job_id: jobId, confirm_reading: true }),
  };
}

export function createDetectedBridgeClient(): BridgeClient | null {
  return typeof window !== "undefined" && window.orionVivaBridge ? createHostBridgeClient(window.orionVivaBridge) : null;
}

export function hasHostBridge(): boolean {
  return typeof window !== "undefined" && Boolean(window.orionVivaBridge);
}
