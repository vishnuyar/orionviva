import { useEffect, useRef, useState } from "react";
import { BridgeRefusal, BridgeTimeout, OPEN_REFUSALS, fiveYearSampleBundled, type SamplePreparation } from "../bridge/contracts";
import { privateSource, sampleSource } from "../surface/sources";
import type { SessionCoordination } from "./useSessionState";
import type { useSessionReads } from "./useSessionReads";
import type { ActionResult } from "../surface/types";

const REMEMBERED_OPEN_DEADLINE_MS = 2_000;
const REMEMBER_CREDENTIAL_DEADLINE_MS = 2_000;
const REMEMBER_OUTCOME_UNKNOWN = "This vault is open, but protecting its vaultphrase stopped answering. The protection may still finish. Before restarting OrionViva, keep the vaultphrase available; if automatic opening does not work next time, enter it again here.";

function bounded<T>(work: Promise<T>, milliseconds: number): Promise<T | null> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve(null), milliseconds);
    work.then(
      (value) => { clearTimeout(timer); resolve(value); },
      (failure) => { clearTimeout(timer); reject(failure); },
    );
  });
}

type Coordination = Pick<SessionCoordination,
  | "dispatch"
  | "hostBridge"
  | "requestId"
  | "activityLimit"
  | "activityFocus"
  | "surfaceRevision"
  | "priorityGeneration"
  | "secondaryGeneration"
  | "destinationGeneration"
  | "retryingDestination"
  | "retryingPriority"
  | "sourceIdentity"
>;

export function useVaultLifecycle(context: Coordination, { readOpenedSource }: Pick<ReturnType<typeof useSessionReads>, "readOpenedSource">) {
  const {
    dispatch,
    hostBridge,
    requestId,
    activityLimit,
    activityFocus,
    surfaceRevision,
    priorityGeneration,
    secondaryGeneration,
    destinationGeneration,
    retryingDestination,
    retryingPriority,
    sourceIdentity,
  } = context;
  const opening = useRef(false);
  const [samplePreparation, setSamplePreparation] = useState<SamplePreparation | null>(null);
  const samplePreparationGeneration = useRef(0);
  useEffect(() => () => { samplePreparationGeneration.current += 1; }, []);
  const [fiveYearSampleAvailable, setFiveYearSampleAvailable] = useState(false);
  const fiveYearSampleAvailableRef = useRef(false);
  useEffect(() => {
    fiveYearSampleAvailableRef.current = false;
    setFiveYearSampleAvailable(false);
    if (!hostBridge) return;
    let cancelled = false;
    void hostBridge.handshake().then((result) => {
      if (cancelled) return;
      const offered = fiveYearSampleBundled(result);
      fiveYearSampleAvailableRef.current = offered;
      setFiveYearSampleAvailable(offered);
    }).catch(() => {
      if (cancelled) return;
      fiveYearSampleAvailableRef.current = false;
      setFiveYearSampleAvailable(false);
    });
    return () => { cancelled = true; };
  }, [hostBridge]);
  const [closingVault, setClosingVault] = useState(false);
  const [rememberedVaultDirectory, setRememberedVaultDirectory] = useState("");
  const [automaticOpenTimedOut, setAutomaticOpenTimedOut] = useState(false);
  const rememberedOpenStarted = useRef(false);
  const rememberWrites = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    if (!hostBridge?.openRememberedVault || rememberedOpenStarted.current) return;
    rememberedOpenStarted.current = true;
    const activeRequest = ++requestId.current;
    dispatch({ type: "opening", requestId: activeRequest });
    void bounded(hostBridge.openRememberedVault(), REMEMBERED_OPEN_DEADLINE_MS)
      .then((result) => {
        if (requestId.current !== activeRequest) return;
        if (result === null) {
          setAutomaticOpenTimedOut(true);
          dispatch({ type: "remembered-open-finished", requestId: activeRequest, said: "Automatic opening stopped answering. Enter the vault directory and vaultphrase below to open it manually; trying manually also replaces the protected default on this device." });
          return;
        }
        if (result.state === "absent") {
          dispatch({ type: "remembered-open-finished", requestId: activeRequest });
          return;
        }
        setRememberedVaultDirectory(result.directory);
        if (result.state === "locked") {
          dispatch({ type: "remembered-open-finished", requestId: activeRequest, said: "The remembered vault is still selected, but it could not be unlocked automatically. Enter its vaultphrase again." });
          return;
        }
        activityLimit.current = 50;
        activityFocus.current = "";
        ++surfaceRevision.current;
        void readOpenedSource(privateSource(hostBridge), activeRequest);
      })
      .catch(() => {
        if (requestId.current === activeRequest) dispatch({ type: "remembered-open-finished", requestId: activeRequest, said: "The remembered vault could not be unlocked automatically. Enter its vaultphrase again to replace the protected credential on this device." });
      });
  }, [hostBridge]);

  return {
    samplePreparation,
    fiveYearSampleAvailable,
    rememberedVaultDirectory,
    automaticOpenTimedOut,
    hostAvailable: Boolean(hostBridge),
    pickerAvailable: Boolean(hostBridge?.pickVaultDirectory),
    backupSavePickerAvailable: Boolean(hostBridge?.pickBackupSavePath),
    backupPickerAvailable: Boolean(hostBridge?.pickDocumentPaths),
    remembersVault: Boolean(hostBridge?.rememberVault),
    hostCloseAvailable: Boolean(hostBridge?.closeVault),
    closingVault,
    async openVault(vaultDirectory: string, passphrase: string, create: boolean) {
      if (!hostBridge || opening.current) return false;
      setSamplePreparation(null);
      opening.current = true;
      sourceIdentity.current?.endPreview?.();
      const nextRequestId = ++requestId.current;
      activityLimit.current = 50;
      activityFocus.current = "";
      ++surfaceRevision.current;
      dispatch({ type: "opening", requestId: nextRequestId });
      try {
        await hostBridge.openVault(vaultDirectory, passphrase, create);
      } catch (refused) {
        // Display sidecar messages only for reviewed folder/passphrase refusal codes;
        // other codes retain the generic UI refusal.
        const said = refused instanceof BridgeTimeout && refused.mayHaveWritten
          ? "Opening or creating this vault stopped answering and may already have changed which vault is active. Inspect the named vault folder, then reopen it before continuing. OrionViva did not retry the open."
          : refused instanceof BridgeRefusal && OPEN_REFUSALS.includes(refused.code) ? refused.message : "";
        if (requestId.current === nextRequestId) dispatch({ type: "open-failed", requestId: nextRequestId, said });
        opening.current = false;
        return false;
      }
      if (requestId.current !== nextRequestId) { opening.current = false; return false; }
      const source = privateSource(hostBridge);
      const reading = readOpenedSource(source, nextRequestId);
      opening.current = false;
      void reading;
      if (hostBridge.rememberVault) {
        const write = rememberWrites.current.then(() => hostBridge.rememberVault!(vaultDirectory, passphrase));
        rememberWrites.current = write.catch(() => undefined);
        void bounded(write, REMEMBER_CREDENTIAL_DEADLINE_MS)
          .then((remembered) => {
            if (remembered === null && requestId.current === nextRequestId) dispatch({ type: "notice", notice: { kind: "refused", text: REMEMBER_OUTCOME_UNKNOWN } });
          })
          .catch(() => {
            if (requestId.current === nextRequestId) dispatch({ type: "notice", notice: { kind: "refused", text: "This vault is open, but this device could not protect its vaultphrase. You will need to enter it again after restarting OrionViva." } });
          });
      }
      return true;
    },
    // Open the engine-owned sample vault without a directory or passphrase argument.
    async openSampleVault(sampleVersion: "starter-h1-2021-v1" | "five-year-life-v1" | "body-h1-2021-v1" = "starter-h1-2021-v1") {
      if (!hostBridge || opening.current) return false;
      if (sampleVersion === "five-year-life-v1" && !fiveYearSampleAvailableRef.current) return false;
      opening.current = true;
      sourceIdentity.current?.endPreview?.();
      const nextRequestId = ++requestId.current;
      activityLimit.current = 50;
      activityFocus.current = "";
      ++surfaceRevision.current;
      dispatch({ type: "opening", requestId: nextRequestId });
      const preparationGeneration = ++samplePreparationGeneration.current;
      const currentPreparation = () => preparationGeneration === samplePreparationGeneration.current && requestId.current === nextRequestId;
      setSamplePreparation(null);
      let frame;
      try {
        if (hostBridge.prepareSampleVault && sampleVersion !== "body-h1-2021-v1") {
          let preparation = await hostBridge.prepareSampleVault(sampleVersion);
          while (currentPreparation()) {
            setSamplePreparation(preparation);
            if (preparation.state === "failed") throw new Error("sample_preparation_failed");
            if (preparation.state === "ready") break;
            if (!hostBridge.readSamplePreparation) throw new Error("sample_preparation_unavailable");
            await new Promise<void>((resolve) => setTimeout(resolve, 1000));
            if (!currentPreparation()) break;
            preparation = await hostBridge.readSamplePreparation(sampleVersion);
          }
          if (!currentPreparation()) { opening.current = false; return false; }
        }
        frame = await hostBridge.openSampleVault(sampleVersion);
      } catch (failure) {
        // Sample-open failures omit directory-specific sidecar messages.
        const unavailable = sampleVersion === "five-year-life-v1" ? "The five-year sample is not ready. Preparation could not be completed. Try again to check it." : sampleVersion === "body-h1-2021-v1" ? "The Financial Body sample could not be opened. Try again to check it." : "The six-month sample is not ready. Preparation could not be completed. Try again to check it.";
        const said = failure instanceof BridgeTimeout && failure.mayHaveWritten ? "Opening the sample vault stopped answering and may already have changed which vault is active. Close and reopen the sample vault before continuing. OrionViva did not retry the open." : unavailable;
        if (currentPreparation()) dispatch({ type: "open-failed", requestId: nextRequestId, said });
        opening.current = false;
        return false;
      }
      if (!currentPreparation()) { opening.current = false; return false; }
      // A sample vault requires its sidecar-supplied frame before opening the shell.
      if (!frame) { dispatch({ type: "open-failed", requestId: nextRequestId, said: "" }); opening.current = false; return false; }
      const source = sampleSource(hostBridge, frame);
      const reading = readOpenedSource(source, nextRequestId);
      opening.current = false;
      void reading;
      return true;
    },
    async pickVaultDirectory() { return hostBridge?.pickVaultDirectory?.() ?? null; },
    async pickBackupSavePath() { return hostBridge?.pickBackupSavePath?.() ?? null; },
    async pickBackupArchive() {
      const paths = await hostBridge?.pickDocumentPaths?.() ?? [];
      if (paths.length > 1) throw new Error("Choose one backup file");
      return paths[0] ?? null;
    },
    async restoreBackup(archive: string, directory: string, passphrase: string): Promise<ActionResult> {
      if (!hostBridge || opening.current) return { state: "unanswered" };
      opening.current = true;
      try {
        return await privateSource(hostBridge).transferActions!.restore(archive, directory, passphrase);
      } catch {
        return { state: "interrupted", message: "Restoring stopped answering. The destination may already contain the restored vault. Inspect that folder before trying again. OrionViva did not retry the restore." };
      } finally { opening.current = false; }
    },
    async closeVault() {
      if (opening.current) return false;
      opening.current = true;
      sourceIdentity.current?.endPreview?.();
      setClosingVault(true);
      try { await hostBridge?.closeVault?.(); return true; }
      catch {
        dispatch({ type: "notice", notice: { kind: "refused", text: "The vault could not be closed. Wait for current work to finish and try again, or quit OrionViva to end access." } });
        return false;
      } finally { opening.current = false; setClosingVault(false); }
    },
    resetDemo() {
      samplePreparationGeneration.current += 1;
      setSamplePreparation(null);
      sourceIdentity.current?.endPreview?.();
      const nextRequestId = ++requestId.current;
      sourceIdentity.current = null;
      retryingDestination.current = null;
      ++destinationGeneration.current;
      retryingPriority.current = null;
      ++priorityGeneration.current;
      ++secondaryGeneration.current;
      activityLimit.current = 50;
      activityFocus.current = "";
      ++surfaceRevision.current;
      dispatch({ type: "reset", requestId: nextRequestId });
    },
  };
}
