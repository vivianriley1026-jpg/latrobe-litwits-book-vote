const createView = document.querySelector("#createView");
const pollView = document.querySelector("#pollView");
const entries = document.querySelector("#entries");
const entryTemplate = document.querySelector("#entryTemplate");
const createForm = document.querySelector("#createForm");
const createMessage = document.querySelector("#createMessage");
const statusPill = document.querySelector("#statusPill");
const pollState = document.querySelector("#pollState");
const pollName = document.querySelector("#pollName");
const timer = document.querySelector("#timer");
const progressBar = document.querySelector("#progressBar");
const shareLink = document.querySelector("#shareLink");
const copyShare = document.querySelector("#copyShare");
const closeNow = document.querySelector("#closeNow");
const voteArea = document.querySelector("#voteArea");
const voteMessage = document.querySelector("#voteMessage");

let activePoll = null;
let timerHandle = null;


function setStatus(text) {
  statusPill.textContent = text;
}

function addEntry(values = {}) {
  const node = entryTemplate.content.firstElementChild.cloneNode(true);
  node.querySelector(".entry-name").value = values.name || "";
  node.querySelector(".entry-title").value = values.title || "";
  node.querySelector(".entry-author").value = values.author || "";
  node.querySelector(".remove-entry").addEventListener("click", () => {
    if (entries.children.length > 2) node.remove();
  });
  entries.append(node);
}

function seedEntries() {
  document.querySelector("#pollTitle").value = "Latrobe Litwits: Next Read";
  addEntry();
  addEntry();
}

function collectEntries() {
  return [...entries.querySelectorAll(".entry-row")].map((row) => ({
    name: row.querySelector(".entry-name").value,
    title: row.querySelector(".entry-title").value,
    author: row.querySelector(".entry-author").value
  }));
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...options
  });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || "Something went wrong.");
  return payload;
}

function pollIdFromPath() {
  const match = window.location.pathname.match(/^\/poll\/([^/]+)$/);
  return match ? match[1] : null;
}

function adminKey() {
  return new URLSearchParams(window.location.search).get("admin");
}

function absoluteUrl(path) {
  return `${window.location.origin}${path}`;
}

function participantName(id) {
  return activePoll.participants.find((person) => person.id === id)?.name || "Someone";
}

function bookMeta(book) {
  return book.author
    ? `Recommended by ${participantName(book.recommenderId)} - ${book.author}`
    : `Recommended by ${participantName(book.recommenderId)}`;
}

function formatRemaining(ms) {
  if (ms <= 0) return "Voting closed";
  const totalMinutes = Math.ceil(ms / 60000);
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return `${days}d ${hours}h left`;
  if (hours > 0) return `${hours}h ${minutes}m left`;
  return `${minutes}m left`;
}

function updateTimer() {
  if (!activePoll) return;

  if (activePoll.phase === "nominations") {
    timer.textContent = activePoll.nominationEnd ? "Nominations close " + localTime(activePoll.nominationEnd) : "Nominations open";
    progressBar.style.width = "0%";
    return;
  }
  const created = new Date(activePoll.votingStartedAt || activePoll.createdAt).getTime();
  const closes = new Date(activePoll.closesAt).getTime();
  const now = Date.now();
  const remaining = closes - now;
  const elapsed = Math.max(0, now - created);
  const total = Math.max(1, closes - created);
  const percent = activePoll.closed ? 100 : Math.min(100, (elapsed / total) * 100);

  progressBar.style.width = `${percent}%`;
  timer.textContent = activePoll.closed ? "Voting closed" : formatRemaining(remaining);

  if (!activePoll.closed && remaining <= 0) loadPoll();
}

function selectedParticipantId() {
  if (activePoll.requiresApproval) {
    const id = nominationCredential()?.participantId;
    return activePoll.participants.some(person=>person.id===id) ? id : "";
  }
  return localStorage.getItem(`bookvote:${activePoll.id}:participant`) || "";
}

function rememberParticipant(id) {
  localStorage.setItem(`bookvote:${activePoll.id}:participant`, id);
}

function renderVoteArea() {
  if (activePoll.phase === "nominations") return renderNominationArea();
  const chosenParticipantId = selectedParticipantId();
  const chosenVote = localStorage.getItem(`vote:${activePoll.id}:${activePoll.roundNumber}:${chosenParticipantId}`);

  if (activePoll.closed) {
    renderResults();
    return;
  }

  const options = activePoll.participants
    .map((person) => `<option value="${person.id}" ${person.id === chosenParticipantId ? "selected" : ""}>${escapeHtml(person.name)}</option>`)
    .join("");

  voteArea.innerHTML = `
    <div class="vote-header">
      <div>
        <p class="eyebrow">${activePoll.roundNumber >= 2 ? `Tiebreaker · Round ${activePoll.roundNumber}` : "Cast your vote"}</p>
        <h2>${activePoll.voteCount} of ${activePoll.participants.length} voted</h2>
      </div>
      <label class="select-wrap">
        Your name
        <select id="participantSelect">
          <option value="">Select</option>
          ${options}
        </select>
      </label>
    </div>
    ${activePoll.allowSelfVote ? '<p class="help runoff-note">In this runoff, everyone may vote for any finalist—including their own recommendation.</p>' : ""}
    <div class="book-list">
      ${activePoll.books.map((book) => {
        const ownBook = !activePoll.allowSelfVote && book.recommenderId === chosenParticipantId;
        const selected = chosenVote === book.id;
        return `
          <article class="book-card ${ownBook ? "disabled" : ""}">
            <div>
              <p class="book-title">${escapeHtml(book.title)}</p>
              <p class="book-meta">${escapeHtml(bookMeta(book))}</p>
            </div>
            <button class="vote-button ${selected ? "selected" : ""}" data-book-id="${book.id}" ${!chosenParticipantId || ownBook ? "disabled" : ""}>
              ${ownBook ? "Yours" : selected ? "Picked" : "Vote"}
            </button>
          </article>
        `;
      }).join("")}
    </div>
    ${roundHistory()}
  `;

  if (activePoll.requiresApproval) {
    const identity = voteArea.querySelector(".select-wrap");
    identity.textContent = chosenParticipantId ? "Voting as " + participantName(chosenParticipantId) :
      "Only approved members can vote. Open this link in the browser you used to join.";
  }
  voteArea.querySelector("#participantSelect")?.addEventListener("change", (event) => {
    rememberParticipant(event.target.value);
    voteMessage.textContent = "";
    renderVoteArea();
  });

  voteArea.querySelectorAll(".vote-button[data-book-id]").forEach((button) => {
    button.addEventListener("click", () => submitVote(button.dataset.bookId));
  });
}

function renderResults() {
  const votesByBook = activePoll.results?.votesByBook || {};
  const winners = new Set(activePoll.randomDraw ? [activePoll.randomDraw.winnerId] : activePoll.results?.winners || []);
  const maxVotes = Math.max(1, ...Object.values(votesByBook));

  pollState.textContent = "Final results";
  voteArea.innerHTML = `
    <div class="vote-header">
      <div>
        <p class="eyebrow">Results</p>
        <h2>${activePoll.voteCount} of ${activePoll.participants.length} voted</h2>
      </div>
    </div>
    ${tieStatus()}
    <div class="results-list">
      ${activePoll.books.map((book) => {
        const count = votesByBook[book.id] || 0;
        const width = Math.max(8, (count / maxVotes) * 100);
        return `
          <article class="book-card ${winners.has(book.id) ? "winner" : ""}">
            <div>
              <p class="book-title">${escapeHtml(book.title)}</p>
              <p class="book-meta">${escapeHtml(bookMeta(book))}</p>
              <div class="progress-wrap" aria-hidden="true"><div class="progress-bar" style="width: ${width}%"></div></div>
            </div>
            <div class="result-count">${count}</div>
          </article>
        `;
      }).join("")}
    </div>
    ${roundHistory()}
  `;
  document.querySelector("#startRunoff, #repeatVote")?.addEventListener("click", () => organizerAction("runoff", "Start a runoff with only the tied books? Everyone can vote again, including for their own finalist. The same member link will work."));
  document.querySelector("#drawWinner")?.addEventListener("click", () => organizerAction("draw", "Randomly select one of the tied runoff winners? Each has an equal chance. The result will be recorded and cannot be redrawn."));
}

function tieStatus() {
  const tied = activePoll.results?.winners || [];
  if (activePoll.randomDraw) {
    const draw = activePoll.randomDraw;
    const winner = activePoll.books.find(b => b.id === draw.winnerId);
    return `<div class="result-notice"><p class="eyebrow">Tiebreaker resolved</p><h2>${escapeHtml(winner?.title || "Winner selected")}</h2><p class="help">Selected by an equal-chance random draw from ${draw.candidateIds.length} tied finalists on ${escapeHtml(new Date(draw.drawnAt).toLocaleString())}. The vote totals below are unchanged.</p></div>`;
  }
  if (!tied.length) return '<p class="help runoff-note">No votes were cast, so there is no winner or tiebreaker.</p>';
  if (tied.length === 1) return "";
  const runoff = activePoll.roundNumber >= 2;
  const explanation = runoff
    ? "The organizer can run another vote or draw one winner at random."
    : "The organizer can open a 5-hour runoff with just these tied books. Everyone gets a fresh vote on the same link.";
  const button = activePoll.isAdmin
    ? `${runoff ? '<button class="secondary" id="repeatVote" type="button">Vote again</button>' : ''}<button class="primary" id="${runoff ? "drawWinner" : "startRunoff"}" type="button">${runoff ? "Draw a winner" : "Start tiebreaker · 5 hours"}</button>` : "";
  return `<div class="result-notice"><h2>${tied.length}-way tie</h2><p class="help">${explanation}</p>${button}</div>`;
}

function roundHistory() {
  const history = activePoll.roundHistory || [];
  if (!history.length) return "";
  return history.map((item,index) => `<details class="round-history"><summary>${index ? "Round "+(index+1)+" results" : "First-round results"} · ${item.voteCount} votes</summary><div class="results-list">${item.books.map(book => `<article class="book-card"><div><p class="book-title">${escapeHtml(book.title)}</p><p class="book-meta">${escapeHtml(book.author)}</p></div><div class="result-count">${item.results.votesByBook[book.id] || 0}</div></article>`).join("")}</div></details>`).join("");
}

async function submitVote(bookId) {
  try {
    voteMessage.textContent = "";
    const participantId = selectedParticipantId();
    const { poll } = await api(`/api/polls/${activePoll.id}/vote`, {
      method: "POST",
      body: JSON.stringify({ editKey: nominationCredential()?.editKey, roundNumber: activePoll.roundNumber, participantId, bookId, adminKey: adminKey() })
    });
    localStorage.setItem(`vote:${poll.id}:${poll.roundNumber}:${participantId}`, bookId);
    activePoll = poll;
    renderPoll();
    voteMessage.style.color = "#167a61";
    voteMessage.textContent = "Vote saved.";
  } catch (error) {
    voteMessage.style.color = "#c84d39";
    voteMessage.textContent = error.message;
  }
}

function renderPoll() {
  createView.classList.add("hidden");
  pollView.classList.remove("hidden");
  const nominating = activePoll.phase === "nominations";
  setStatus(nominating ? "Nominations" : activePoll.closed ? "Closed" : "Voting");
  pollState.textContent = nominating ? "Collecting the next shortlist" : activePoll.closed ? "Final results" : activePoll.roundNumber >= 2 ? `Tiebreaker · Round ${activePoll.roundNumber}` : "Open ballot";
  pollName.textContent = activePoll.title;
  shareLink.value = absoluteUrl(`/poll/${activePoll.id}`);
  closeNow.classList.toggle("hidden", !activePoll.isAdmin || activePoll.closed || nominating);
  document.querySelector("#organizerControls").classList.toggle("hidden", !activePoll.isAdmin);
  document.querySelector("#organizerLink").value = activePoll.isAdmin ? window.location.href : "";
  updateOrganizer();
  renderVoteArea();
  updateTimer();
  clearInterval(timerHandle);
  timerHandle = setInterval(refreshPoll, 15000);
}

async function loadPoll() {
  const id = pollIdFromPath();
  if (!id) return;

  try {
    const params = adminKey() ? `?admin=${encodeURIComponent(adminKey())}` : "";
    const { poll } = await api(`/api/polls/${id}${params}`);
    activePoll = poll;
    renderPoll();
  } catch (error) {
    setStatus("Missing");
    createView.classList.remove("hidden");
    pollView.classList.add("hidden");
    createMessage.textContent = error.message;
  }
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#039;"
  }[char]));
}

document.querySelector("#addEntry").addEventListener("click", () => addEntry());

createForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  createMessage.textContent = "";
  setStatus("Creating");

  try {
    const payload = {
      title: document.querySelector("#pollTitle").value,
      nomHours: Number(new FormData(createForm).get("nomHours")),
      automaticRunoff: true,
      runoffHours: Number(new FormData(createForm).get("runoffHours")),
      hours: Number(new FormData(createForm).get("hours")),
      mode: document.querySelector("#collectionMode").value,
      entries: collectEntries()
    };
    const result = await api("/api/polls", {
      method: "POST",
      body: JSON.stringify(payload)
    });
    activePoll = result.poll;
    window.history.pushState({}, "", result.adminPath);
    renderPoll();
  } catch (error) {
    setStatus("Ready");
    createMessage.textContent = error.message;
  }
});

function message(text, success = false) {
  voteMessage.style.color = success ? "#167a61" : "#c84d39";
  voteMessage.textContent = text;
}

function localTime(value) {
  return new Date(value).toLocaleString("en-US", {month:"short", day:"numeric", hour:"numeric", minute:"2-digit",timeZoneName:"short"});
}

function schedulePanel(button,roster) {
  const saved = activePoll.schedule;
  const key = JSON.stringify([activePoll.id,saved || null]);
  let panel = document.querySelector("#schedulePanel");
  if (panel?.dataset.key === key) return;
  panel?.remove();
  panel = document.createElement("section");
  panel.dataset.key = key;
  panel.id = "schedulePanel";
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const hours = saved?.hours || activePoll.durationHours;
  const when = saved ? new Date(saved.startAt) : new Date();
  if (!saved) when.setHours(19,30,0,0);
  const local = new Date(when.getTime()-when.getTimezoneOffset()*60000).toISOString().slice(0,16).replace("T"," ");
  panel.innerHTML = `
    <p class="eyebrow">Schedule voting</p>
    <label>Start in ${escapeHtml(zone)}<input id="startDate" type="text" placeholder="YYYY-MM-DD HH:MM" value="${local}" /></label>
    <label>Voting period<select id="voteHours">${[5,24,48,72,168].map(n=>`<option value="${n}" ${n===hours?"selected":""}>${n} hours</option>`).join("")}</select></label>
    <label class="check-label"><input type="checkbox" id="includeFuture" ${saved?.includeFuture?"checked":""}/>Also approve everyone who joins after I save, without individual review</label>
    <button id="saveSchedule" class="primary" type="button">${saved?"Update schedule":"Save schedule"}</button>
    ${saved?'<button class="secondary" id="cancelSchedule" type="button">Cancel schedule</button>':""}
    <p id="scheduleNote" class="help"></p>`;
  button.before(panel);
  panel.querySelector("#saveSchedule").onclick = () => organizerAction("schedule");
  if (saved) {
    panel.querySelector("#cancelSchedule").onclick = () => organizerAction("cancelSchedule","Cancel the timed start and keep nominations open?");
    panel.querySelector("#scheduleNote").textContent = "Saved. Voting runs from "+localTime(saved.startAt)+" to "+localTime(Date.parse(saved.startAt)+saved.hours*3600000)+".";
  }
}

function updateOrganizer() {
  const nominating = activePoll.phase === "nominations";
  const button = document.querySelector("#startVoting");
  let roster = document.querySelector("#reviewRoster");
  if (roster && !nominating) {
    roster.remove();
    document.querySelector("#schedulePanel")?.remove();
  }
  if (nominating && activePoll.isAdmin && activePoll.requiresApproval) {
    if (!roster) {
      roster = document.createElement("div");
      roster.id = "reviewRoster";
      button.before(roster);
    }
    if (roster.dataset.version !== String(activePoll.rosterRevision) || roster.dataset.saved !== JSON.stringify(activePoll.schedule || null)) {
      roster.dataset.saved = JSON.stringify(activePoll.schedule || null);
      roster.dataset.version = activePoll.rosterRevision;
      roster.innerHTML = '<p class="help">Check each member you recognize. Unchecked entries and their books will be excluded. If anyone edits the list, review it again.</p>' +
        activePoll.participants.map(p => {
          const book = activePoll.books.find(b=>b.recommenderId===p.id);
          return `<label class="check-label"><input type="checkbox" value="${escapeHtml(p.id)}"> <span>${escapeHtml(p.name)} · ${book ? escapeHtml(book.title) : "Vote only"}</span></label>`;
        }).join("");
    }
    const saved = activePoll.schedule;
    if (saved && roster.dataset.loaded !== roster.dataset.version + roster.dataset.saved) {
      for (const box of roster.querySelectorAll("input")) {
        box.checked = saved.approvedIds.includes(box.value) || (saved.includeFuture && !saved.reviewedIds.includes(box.value));
      }
      roster.dataset.loaded = roster.dataset.version + roster.dataset.saved;
    }
    schedulePanel(button,roster);
    button.textContent = "Approve selected members & start now";
  }
  button.classList.toggle("hidden", !nominating || Boolean(activePoll.schedule));
  button.disabled = activePoll.books.length < 2;
  document.querySelector("#startHelp").textContent = nominating
    ? `Wait for everyone to join, including members who only want to vote. At least two books are required. Voting lasts ${activePoll.durationHours} hours. ${activePoll.nominationEnd ? "Voting opens at the saved time. Save any changes to your approvals." : "Approve names and schedule voting or start now."}` : "";
}

function nominationCredential() {
  try { return JSON.parse(localStorage.getItem(`bookvote:${activePoll.id}:nomination`) || "null"); }
  catch { return null; }
}

function renderNominationList() {
  const list = document.querySelector("#nominationList");
  if (!list) return;
  document.querySelector("#nominationCount").textContent = `${activePoll.books.length} books · ${activePoll.participants.length} members joined`;
  list.innerHTML = activePoll.books.map(book => `
    <article class="book-card"><div>
      <p class="book-title">${escapeHtml(book.title)}</p>
      <p class="book-meta">${escapeHtml(bookMeta(book))}</p>
    </div></article>`).join("") || '<p class="help empty-list">The shortlist starts here. Add the first recommendation above.</p>';
  const voters = activePoll.participants.filter(p => !activePoll.books.some(b => b.recommenderId === p.id));
  document.querySelector("#votersOnly").textContent = voters.length ? `Joining just to vote: ${voters.map(p => p.name).join(", ")}` : "";
}

function renderNominationArea() {
  const credential = nominationCredential();
  const person = activePoll.participants.find(p => p.id === credential?.participantId);
  const book = activePoll.books.find(b => b.recommenderId === person?.id);
  const voterOnly = Boolean(person && !book);
  voteArea.innerHTML = `
    <p class="eyebrow">Everyone gets a pick</p>
    <h2>${person ? "Your recommendation" : "What should we read next?"}</h2>
    <p class="help">Join even if you only want to vote. Return on this same device and browser after the organizer approves the roster. Avoid private browsing and keep your site data.</p>
    <form id="nominationForm" class="stack">
      <label>Your name<input id="nomineeName" name="name" required maxlength="60" autocomplete="name" value="${escapeHtml(person?.name || "")}" placeholder="First and last name" /></label>
      <label class="check-label"><input id="voterOnly" type="checkbox" ${voterOnly ? "checked" : ""} /> I’ll join the vote without recommending a book</label>
      <div id="bookFields" class="nomination-fields ${voterOnly ? "hidden" : ""}">
        <label>Book title<input name="title" id="nomineeTitle" maxlength="120" ${voterOnly ? "" : "required"} value="${escapeHtml(book?.title || "")}" placeholder="The book you want the club to read" /></label>
        <label>Author<input name="author" id="nomineeAuthor" maxlength="80" ${voterOnly ? "" : "required"} value="${escapeHtml(book?.author || "")}" placeholder="Author’s name" /></label>
      </div>
      <button class="primary" type="submit">${person ? "Save changes" : "Submit my recommendation"}</button>
    </form>
    <section class="shortlist" aria-label="Current nominations">
      <p class="eyebrow">The growing shortlist</p>
      <h2 id="nominationCount"></h2>
      <div id="nominationList" class="book-list"></div>
      <p id="votersOnly" class="help"></p>
      <p class="help">This list refreshes automatically. Return to this same link to vote.</p>
    </section>`;
  const only = document.querySelector("#voterOnly");
  function toggleBookFields() {
    document.querySelector("#bookFields").classList.toggle("hidden", only.checked);
    for (const id of ["#nomineeTitle", "#nomineeAuthor"]) document.querySelector(id).required = !only.checked;
    document.querySelector('#nominationForm button[type="submit"]').textContent = person ? "Save changes" : only.checked ? "Join the vote" : "Submit my recommendation";
  }
  only.addEventListener("change", toggleBookFields);
  toggleBookFields();
  document.querySelector("#nominationForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = event.target.querySelector('button[type="submit"]');
    button.disabled = true;
    message("");
    try {
      // Check that an edit key can be kept before creating the entry.
      localStorage.setItem("bookvote:storage-check", "ok");
      localStorage.removeItem("bookvote:storage-check");
      const result = await api(`/api/polls/${activePoll.id}/nominate`, {
        method: "POST",
        body: JSON.stringify({
          name: document.querySelector("#nomineeName").value,
          title: document.querySelector("#nomineeTitle").value,
          author: document.querySelector("#nomineeAuthor").value,
          voterOnly: only.checked,
          participantId: person ? credential.participantId : undefined,
          editKey: person ? credential.editKey : undefined,
          adminKey: adminKey()
        })
      });
      localStorage.setItem(`bookvote:${activePoll.id}:nomination`, JSON.stringify({ participantId: result.participantId, editKey: result.editKey }));
      rememberParticipant(result.participantId);
      activePoll = result.poll;
      renderPoll();
      message("Saved. Use this same browser to vote after the organizer approves you.", true);
    } catch (error) { message(error.message); }
    finally { button.disabled = false; }
  });
  renderNominationList();
}

let refreshing = false;
async function refreshPoll() {
  updateTimer();
  if (refreshing || !activePoll) return;
  refreshing = true;
  try {
    const params = adminKey() ? `?admin=${encodeURIComponent(adminKey())}` : "";
    const { poll } = await api(`/api/polls/${activePoll.id}${params}`);
    const changedPhase = poll.phase !== activePoll.phase || poll.closed !== activePoll.closed || poll.roundNumber !== activePoll.roundNumber || poll.randomDraw?.winnerId !== activePoll.randomDraw?.winnerId;
    activePoll = poll;
    if (changedPhase) {
      renderPoll();
      message(poll.closed ? "Voting has closed. Results are below." : "Voting is now open. Use the browser you joined with.", true);
    } else if (poll.phase === "nominations") {
      // Do not replace the form or erase an in-progress recommendation.
      updateTimer();
      renderNominationList();
      updateOrganizer();
    }
  } catch { /* Keep the member's form intact through a brief connection failure. */ }
  finally { refreshing = false; }
}

async function copyLink(input, button, normalText) {
  try {
    await navigator.clipboard.writeText(input.value);
    button.textContent = "Copied";
    setTimeout(() => { button.textContent = normalText; }, 1400);
  } catch {
    input.focus(); input.select();
    message("Select and copy the highlighted link manually.");
  }
}
copyShare.addEventListener("click", () => copyLink(shareLink, copyShare, "Copy"));
document.querySelector("#copyOrganizer").addEventListener("click", (event) => copyLink(document.querySelector("#organizerLink"), event.target, "Copy private link"));

async function organizerAction(action, prompt) {
  const approval = {};
  if (["start","schedule"].includes(action) && activePoll.requiresApproval) {
    const roster = document.querySelector("#reviewRoster");
    const ids = [...roster.querySelectorAll("input:checked")].map(el=>el.value);
    if (activePoll.books.filter(b=>ids.includes(b.recommenderId)).length < 2) return message("Select at least two members with books.");
    approval.approvedIds = ids;
    approval.rosterRevision = Number(roster.dataset.version);
    const names = activePoll.participants.filter(p=>ids.includes(p.id)).map(p=>p.name);
    prompt = "Start voting for these members only? "+names.join(", ")+". Other entries will be excluded.";
  }
  if (action === "schedule") {
    const raw = document.querySelector("#startDate").value.trim();
    const at = Date.parse(raw.replace(" ","T"));
    if (!/^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(raw) || !Number.isFinite(at) || at <= Date.now()) return message("Use YYYY-MM-DD HH:MM with a future local time.");
    approval.startAt = new Date(at).toISOString();
    approval.hours = Number(document.querySelector("#voteHours").value);
    approval.includeFuture = document.querySelector("#includeFuture").checked;
    prompt = "Close nominations and start voting at "+localTime(at)+"? Voting ends "+localTime(at+approval.hours*3600000)+". "+approval.approvedIds.length+" selected members"+(approval.includeFuture?" and all future arrivals.":" only.");
  }
  if (action === "cancelSchedule") approval.cancelSchedule = true;
  if (!window.confirm(prompt)) return;
  try {
    const { poll } = await api(`/api/polls/${activePoll.id}/${["schedule","cancelSchedule"].includes(action)?"start":action}`, {
      method: "POST", body: JSON.stringify({ ...approval, roundNumber: activePoll.roundNumber, adminKey: adminKey() })
    });
    activePoll = poll;
    renderPoll();
    const notices = { schedule:"Schedule saved.", cancelSchedule:"Schedule canceled.", start: "Voting is open. Share the same member link with the club.", close: "Voting is closed. Results are ready.", runoff: "The runoff is open. Share the same member link again.", draw: "The random-draw winner is recorded. No votes were changed." };
    message(action === "close" && !poll.closed ? "Tie! The runoff is open on the same link." : notices[action], true);
  } catch (error) { message(error.message); }
}
document.querySelector("#startVoting").addEventListener("click", () => organizerAction("start", `Everyone ready? This locks the member list and recommendations, and starts ${activePoll.durationHours} hours of voting.`));
closeNow.addEventListener("click", () => organizerAction("close", "Close voting now and reveal the results? This cannot be undone."));

document.querySelector("#collectionMode").addEventListener("change", (event) => {
  const manual = event.target.value === "manual";
  document.querySelector("#manualEntries").classList.toggle("hidden", !manual);
  document.querySelector("#collectionHelp").textContent = manual
    ? "Add every voter. Leave the book blank for anyone who wants to vote without a recommendation. Voting starts as soon as you create the link."
    : "Send one link to the club. Members add their own recommendations, then vote on the same link.";
});
window.addEventListener("popstate", () => {
  clearInterval(timerHandle);
  if (pollIdFromPath()) loadPoll();
  else { activePoll = null; pollView.classList.add("hidden"); createView.classList.remove("hidden"); setStatus("Ready"); }
});
seedEntries();
loadPoll();

const collection = document.querySelector("#collectionMode");
function showWindow() {
  document.querySelector("#nomWindow").classList.add("hidden");
  document.querySelector("#collectionHelp").textContent = collection.value === "nominations" ?
    "Share one link. Everyone joins in their own browser. Review and approve the roster from your private link to open voting." :
    "Manual ballots use the honor system. Anyone with the link can vote under a listed name. Choose shared nominations for protected voting.";
}
collection.addEventListener("change",showWindow);
showWindow();
