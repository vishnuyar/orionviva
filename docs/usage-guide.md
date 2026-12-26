# Using OrionViva

OrionViva turns financial statements into a local, evidence-backed financial
picture. The application separates currencies, shows what each figure rests on,
and exposes uncertainty rather than filling gaps silently.

## Open in browser

In a build containing this feature, expand **Browser access** and choose **Open in browser** in OrionViva.
Keep the installed app running while you use the browser on the same computer.
The browser uses the same vault format and financial engine as the desktop.
If a private vault is already open, it remains active in the browser. You can
also create or open another vault using the controls below. A sample session
can be re-entered with **Try sample data**; it never opens a private default.

**Choose folder** and **Choose statement file** open operating-system dialogs supplied
by OrionViva. They may appear beside the app rather than inside the browser.
Use **Choose statement file** for one document or **Choose multiple documents**
when that control is available. Browser drag-and-drop is not supported; use the
file actions. Selected originals are not moved or rewritten and the host does
not stage a plaintext upload copy.

Reloading the authorized tab reconnects when its previous page releases control.
Duplicated or additional tabs cannot take over. If a crash or interrupted reload
leaves access unavailable, stop browser access in the app and open a new session.
The vaultphrase is never saved in browser storage; a revocable session credential
is held in that tab's session storage until access ends.

Choose **Return to desktop** after current work finishes. **Stop browser access**
revokes the browser immediately; if a request was already admitted, it finishes
before desktop control returns. An interrupted display is not proof that an
import was cancelled: inspect the vault before repeating work. Quitting the app
closes its local service. This is not remote access or an installation-free website.

## If a request stops answering

The desktop app stops waiting at a bounded deadline instead of leaving a
spinner indefinitely. A timed-out read keeps the last valid information on
screen, or says that an initial read is unavailable and can be reopened. A
timed-out action that could have changed the vault is reported as outcome
unknown: check the vault before trying again. OrionViva does not automatically
repeat writes, paid model work, exports, restores, or vault opens after an
interruption.

## Explore safely with the sample vault

Choose **Try sample data** from the welcome screen. Everything inside it is
invented. A visible frame identifies the sample until it is closed.

The current source implementation restores a prepared synthetic vault without
calling a model. Its complete artifact and installed delivery are still under
verification. Existing installed builds have not been replaced during this
work. See the [prepared-sample record](prepared-sample.md).

Use the sample to explore The Desk, account tiles, the coverage grid,
Horizon, Ephemeral Surfaces, Review, Plans, and settings before adding
personal documents.

## Create or open a private vault

A vault is an encrypted local folder containing the financial record.

To create one:

1. Choose **Set up my vault** on the welcome screen, then choose or enter an empty folder.
2. Enter a strong vaultphrase.
3. Select **Make a new vault in that folder**.
4. Choose **Make and open vault**.

To open an existing vault, choose **Open existing vault** on the welcome screen, then choose its folder,
enter its vaultphrase, and choose **Open local vault**.

After a successful open on macOS or Windows, OrionViva protects the folder and
vaultphrase in the operating system credential store. That private vault opens
by default on later launches. Opening or creating another private vault replaces
the default. The sample vault never replaces it.

Keep the vaultphrase somewhere independent. Moving the vault to another device,
using another operating-system account, or losing the protected credential
requires the vaultphrase again.

## Add statements

A new private vault with no accounts shows a first-statement guide on The Desk.
Use its settings link to review document-reading configuration, or its statement
link to begin adding a file. Saving an original and interpreting it are separate
steps: configuration can allow relevant document data to reach the chosen model.

Attach a statement from the paperclip on Horizon, or type `statements`.
An import asks on a Consent Card before it proceeds.

1. Choose one supported file.
2. Wait for the visible capture and reading job to settle.
3. Inspect the document row for its reading, resolution, and contribution
   state.
4. Add the next statement only after understanding the prior result.

Each original is captured separately. A saved document can remain waiting
when no reader is configured; saved and fully interpreted are different states.
A failed read does not mean the encrypted source was deleted.

For a selection, choose **Choose multiple documents** and select up to 1000
files. Originals are encrypted before reading begins. Up to three readers can
use the configured service concurrently; new readings may incur charges.
Finished results become available throughout the vault after each group of up
to three documents. You can navigate while the selection continues. Figures
cover posted records; queued, held and unread documents are not proof of complete
financial coverage. A finished selection does not mean every document posted.

**Stop remaining documents** keeps completed work and asks active requests to
finish before stopping. After closing and reopening the vault, find **Saved
document selections** in Statements and choose the matching **Continue saved
selection**. Completed readings are checked and reused; pending documents may
start new readings. Captured originals no longer depend on the external files.
If capture itself was interrupted, uncaptured files still need to be available.
An interrupted selection first offers **Inspect interrupted selection**. Review
its document results before continuing. An uncertain request stays held rather
than being sent again automatically.

Expand **Check for matching records** and choose **Check records** to reconcile information already in
the vault, including matching transfers and resolving gaps. Rescan does not send
documents to a model or read their contents again, and should not create a
second financial effect for the same source.

Older individual jobs can instead appear under **Interrupted statements** in
Statements. Match the **Import reference** to the original attempt. When offered,
**Read saved original again** uses the encrypted
copy already in the vault, so the source file need not still exist. Choosing it
authorizes another read by the configured service, which may send the document
and incur charges again. Nothing retries automatically.

The app checks the saved original and financial history before another read.
Cancelled jobs and uncertain or partial financial writes cannot use this retry.
Follow the displayed inspection guidance in those cases; do not assume a failed
job means nothing was saved. Jobs without a saved recovery receipt may
not appear here.

## Read the financial picture

### The Desk

The Desk is the home screen after a vault opens. It shows net worth, account
tiles, and a coverage grid. There is no sidebar. Amounts from different
currencies remain separate; OrionViva does not invent an exchange rate or a
converted grand total.

Account tiles scale with balance. A larger balance takes more of the field.
Account type uses a quiet hue. A missing balance is marked unavailable, not
shown as zero.

The coverage grid is accounts by recent months. A filled cell opens that
month. A fogged cell is a gap: click it to attach a statement.

Open a figure to see an Ephemeral Surface: the amount, the accounts or
entries behind it, and the source documents. Close it to return to The Desk.

Every material figure should be read with its:

- Currency and amount.
- Measurement date or period.
- Evidence grade.
- Coverage and exclusions.
- Evidence action, when supplied.

### Accounts

Type `accounts` in Horizon to list the instruments in the current read. Open
an account to see its account-scoped ledger, statement coverage, reconciliation
state, month groups, transaction evidence, and supported corrections.
`← Back to Desk` returns.

A liability speaks as an amount owed rather than pretending to be a negative
deposit. A missing balance is different from a zero balance and should be shown
as unavailable.

### Transactions

Type `transactions` in Horizon. Transactions provides search, authored filters, evidence, and only those
corrections the backend authorizes. Depending on the movement, available
actions can include classification, economic meaning, tags, and transfer
confirmation or rejection.

An action receipt is not itself financial truth. OrionViva rereads the vault
before replacing totals or rows after a correction. If that reread fails, the
last valid picture remains visible with a stale or reopen warning.

### Statements

Type `statements` in Horizon. Statements is the document index and capture workspace. It distinguishes files
that were saved, read, resolved, contributed to the financial picture, left
waiting, or failed. Select a row to inspect only that document's supplied
details. Optional file metadata is under **File and source details**. Import
receipts distinguish saving, reading, and financial contribution; an unknown
progress total is shown without a percentage. The upload reply does not identify
a resulting document, so the receipt does not guess a document to open.
Choose **View saved original** to open a supported saved source locally. PDF
previews show one page at a time; PNG/JPEG images and plain UTF-8 text are also
supported. Use Previous/Next page, the text alternative when available, zoom and
Close original. This does not invoke your document reader or verify the figures.
Highlighted source regions remain unavailable. Preview limits and current
platform support are described in [local source previews](original-source-preview.md).

### Review

Review contains explicit questions and transaction decisions that require a
person. Its navigation count describes actionable work supplied by the vault.
Opening an item should lead to the exact question or transaction it represents.

Answer only what is known. Deferring or declining is preferable to guessing.
Completed actions update the queue after an authoritative reread. After a
confirmed resolution, **Next item** opens the next available question or
transaction in the recorded order. A partial or failed refresh does not claim
that review is complete. Review answers have no general undo; supported
accounting corrections and transfer links have their own reversal controls.

### Plans

Plans creates local goal drafts and reservations. Calculating a draft records
nothing. Holding a proposal moves no money. Persistence requires a separate,
explicit confirmation of the exact proposal shown.

## Inspect evidence

Use a figure's evidence action to see the source records supporting it. Check
that the drawer names the intended figure, currency, document, and page or
source region when supplied. Follow a document link, then explicitly choose
**View saved original** to inspect supported saved content. The drawer and
document metadata alone do not display the original.

Evidence can establish where OrionViva obtained a claim. It does not make an
old, incomplete, or conflicting source current, so also read the figure's date,
grade, coverage, and qualifications.

## Ask from Horizon

Horizon is the bar at the bottom of The Desk. Type a question, or use the
microphone when voice intake is available. Horizon is separate from Review.
Ask questions about the records already in the vault, such as:

- What is my net worth in each currency?
- Which balance is stalest?
- What evidence supports this account balance?
- What was counted as spending during this period?
- Which accounts or documents are excluded from this answer?

A settled Horizon answer opens above the bar. It shows **Locked vault facts**
first, then **Explanation**. Answers should cite vault evidence and refuse
unsupported combinations. Horizon should not silently convert currencies,
invent missing dates, or change financial records merely because a question
was asked.

Exact Horizon words open existing views: `accounts`, `transactions`,
`statements`, `review`, `plans`, `settings`. `desk` returns home.

When a configured model is required, a Consent Card asks before relevant
question or document data leaves the machine. You can approve, keep the
answer local, or decline. Settings records the observed outbound activity.

Numerical answers can expose a **Numerical receipt** through their figure's
evidence control. It shows exact values, quantities, currencies, dates, subjects
and population boundaries. Where supplied, it shows numerical sources,
recorded starting measurements, local goal activity, current-question premises
and calculation limitations. Local reservations are not bank transfers, and
hypothetical results carry no bank evidence grade. Older saved answers can lack
receipts; unavailable receipts are not reconstructed from answer text. See
[numerical answer receipts](numerical-answer-receipts.md).

## Trust, privacy, and settings

Type `settings` in Horizon, or press `Cmd+,`, to inspect:

- The running engine identity and available lifecycle information.
- Observed outbound model activity and disclosed usage or cost.
- Verification display preferences.
- Model and presentation configuration proposals.
- Maintenance and privacy-filtered diagnostics when available.
- Vault export and restore controls.

Expand **Model connection settings** in Trust & settings to edit the provider,
exact model name, service address, and key. Current settings and any proposed
change remain visible outside that disclosure. Model configuration changes use
a propose-and-confirm flow. Provider keys must
not be included in screenshots, reports, diagnostics, or shared configuration.

## Close, switch, export, and restore

In the installed desktop and its browser interface, closing a vault releases
the active engine and removes its contents from the screen. Reloading or moving
between those interfaces does not reopen it; open a vault explicitly to resume.
On macOS and Windows, closing does not erase the protected default: the same
vault may open on the next application launch unless another private vault is
successfully opened. The development acceptance host has no native close
capability and clears only its interface.

To switch defaults, open or create another private vault successfully.

Export writes an encrypted copy. Restore writes into an empty destination and
requires the vaultphrase. Neither operation makes an unencrypted copy, and an
export is not useful without the vaultphrase.

In **Trust & settings**, choose **Choose backup location** to select a new
`.orionvault` file, then choose **Take a copy** to write it. **Choose backup
file** and **Choose restore folder** fill the restore paths; enter the backup’s
passphrase and choose **Bring it back** to restore. These chooser buttons appear
when the host supports them. You can always enter paths directly. Choosing a
path or cancelling a chooser never exports or restores a vault.

To recover when no vault is open, choose **Restore a backup** on the welcome
screen. Choose the `.orionvault` file and an empty destination folder, then
enter the backup's passphrase. File and folder choosers are available when the
host offers them; you can also enter the paths directly.

OrionViva verifies the backup in a private temporary folder before publishing
the recovered vault. A wrong passphrase or failed verification leaves the
destination available for a corrected attempt. Existing files are never
replaced. After a completed restore, choose **Open restored vault** and enter
its passphrase again. Restoring alone does not open the vault or save a device
credential. If a restore stops answering, inspect the destination before
trying again: it may already contain the restored vault.

## Recovery behavior

If an ordinary surface read fails, OrionViva keeps the last valid picture rather
than replacing it with an empty vault. If the native bridge restarts, it may
retry a read only after reopening the exact active private vault from the
protected device credential. It never automatically replays a write.

A sample-vault failure must never open a remembered private vault. If automatic
unlock fails, OrionViva keeps the remembered folder selected and asks for its
vaultphrase again without displaying or logging the stored credential.

## Keyboard and accessibility

Primary actions and destinations are keyboard reachable. Use Tab and Shift+Tab
to move, Enter or Space to activate controls, and Escape to close an Ephemeral
Surface or Consent Card. `Cmd+K` focuses Horizon. `Cmd+,` opens settings.
Focus should return to the action that opened a surface or to the relevant
page heading after navigation.

If focus becomes trapped, invisible, or unable to reach a primary action, treat
that as a product defect rather than working around it with hidden controls.

## When something looks wrong

Do not correct a record until checking:

1. The selected vault and whether it is sample or private.
2. The figure's currency and measurement date.
3. Coverage, exclusions, and evidence grade.
4. The linked source evidence.
5. Whether a capture, rescan, or reread is still running.

Use safe labels when reporting a defect. Never include vaultphrases, API keys,
full account numbers, private document contents, or unredacted screenshots in a
public issue. Report security-sensitive issues through
[SECURITY.md](../SECURITY.md).
