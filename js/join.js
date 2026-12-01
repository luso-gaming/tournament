
import { supabase } from "/js/supabase.js";

/* ───────────────────────────
   STATE
─────────────────────────── */

let allPastCards = [];
let myTournamentIds = new Set();
let joinedMap = {};
let currentPastFilter = "all";

const PAST_CHUNK = 6;
let pastOffset = 0;
let pastHasMore = true;
let pastLoading = false;

const IST_OFFSET_MINUTES = 330;
const COUNTDOWN_INTERVALS = new Map();
const IDP_UPDATE_INTERVALS = new Map();
const IDP_REFRESH_INTERVALS = new Map();

/* ───────────────────────────
   HELPERS
─────────────────────────── */

function getBannerByType(type) {
  const banners = {
    elite: "/assets/images/elite.webp",
    pro: "/assets/images/pro.webp",
    legend: "/assets/images/legend.webp"
  };

  return banners[type] || "/assets/images/elite.webp";
}

/*
  Convert date/time into a timestamp using IST.
*/
function getIndiaDateTime(date, time) {
  if (!date || !time) return null;

  const dateParts = String(date).split("-").map(Number);
  const timeParts = String(time).split(":").map(Number);

  if (dateParts.length !== 3 || timeParts.length < 2) {
    return null;
  }

  const [year, month, day] = dateParts;
  const [hour, minute, second = 0] = timeParts;

  if (
    !year || !month || !day ||
    month < 1 || month > 12 ||
    day < 1 || day > 31 ||
    hour < 0 || hour > 23 ||
    minute < 0 || minute > 59 ||
    second < 0 || second > 59
  ) {
    return null;
  }

  const utcTimestamp = Date.UTC(
    year,
    month - 1,
    day,
    hour,
    minute,
    second
  ) - IST_OFFSET_MINUTES * 60 * 1000;

  return new Date(utcTimestamp);
}

function formatIndiaDateTime(date) {
  if (!date || isNaN(date.getTime())) {
    return "Schedule unavailable";
  }

  return date.toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true
  });
}

function formatIdpCountdown(milliseconds) {
  const totalSeconds = Math.max(
    0,
    Math.floor(milliseconds / 1000)
  );

  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (days > 0) {
    return `${days}d ${hours}h ${minutes}m`;
  }

  return [
    String(hours).padStart(2, "0"),
    String(minutes).padStart(2, "0"),
    String(seconds).padStart(2, "0")
  ].join(":");
}

/* ───────────────────────────
   PARTICIPANT COUNTS
─────────────────────────── */

async function getParticipantCounts(tournamentIds) {
  const counts = {};

  if (!tournamentIds.length) return counts;

  const { data, error } = await supabase
    .from("participants")
    .select("tournament_id")
    .in("tournament_id", tournamentIds);

  if (error) {
    console.error("Participant count error:", error);
    return counts;
  }

  data?.forEach(p => {
    counts[p.tournament_id] =
      (counts[p.tournament_id] || 0) + 1;
  });

  return counts;
}

/* ───────────────────────────
   MULTI-MATCH DATA
─────────────────────────── */

async function getTournamentMatches(tournamentIds) {
  const matchesByTournament = {};

  if (!tournamentIds.length) {
    return matchesByTournament;
  }

  const { data, error } = await supabase
    .from("tournament_matches")
    .select(`
      id,
      tournament_id,
      match_number,
      match_name,
      map,
      match_date,
      start_time,
      room_id,
      room_password,
      status
    `)
    .in("tournament_id", tournamentIds)
    .order("match_number", { ascending: true });

  if (error) {
    console.error("Tournament matches error:", error);
    return matchesByTournament;
  }

  (data || []).forEach(match => {
    if (!matchesByTournament[match.tournament_id]) {
      matchesByTournament[match.tournament_id] = [];
    }

    matchesByTournament[match.tournament_id].push(match);
  });

  return matchesByTournament;
}

/* ───────────────────────────
   INIT
─────────────────────────── */

document.addEventListener("DOMContentLoaded", () => {
  const allBtn = document.getElementById("allPastBtn");
  const myBtn = document.getElementById("myPastBtn");

  if (allBtn && myBtn) {
    moveSlider(allBtn);

    allBtn.addEventListener("click", () => {
      currentPastFilter = "all";
      setActiveBtn("allPastBtn");
      moveSlider(allBtn);
      renderPastTournaments();
    });

    myBtn.addEventListener("click", () => {
      currentPastFilter = "my";
      setActiveBtn("myPastBtn");
      moveSlider(myBtn);
      renderPastTournaments();
    });
  }

  document.addEventListener("click", e => {
    const btn = e.target.closest(".join-btn");

    if (btn) {
      handleJoinClick(btn);
    }

    const loadMoreBtn = e.target.closest("#loadMorePastBtn");

    if (loadMoreBtn) {
      loadMorePastTournaments();
    }
  });

  init();
});

async function init() {
  showActiveSkeleton();
  showPastSkeleton();

  const { data: { session } } = await supabase.auth.getSession();

  if (session) {
    const { data: joined, error } = await supabase
      .from("participants")
      .select("tournament_id, slot_number")
      .eq("user_id", session.user.id);

    if (!error && joined) {
      joined.forEach(j => {
        myTournamentIds.add(j.tournament_id);
        joinedMap[j.tournament_id] = j.slot_number;
      });
    }
  }

  await loadActiveTournaments();
  await loadMorePastTournaments();
}

/* ───────────────────────────
   ACTIVE / UPCOMING / LIVE
─────────────────────────── */

async function loadActiveTournaments() {
  const container = document.getElementById("tournamentList");

  if (!container) return;

  const { data, error } = await supabase
    .from("tournaments")
    .select("*")
    .neq("status", "completed")
    .order("start_date", { ascending: true });

  container.innerHTML = "";

  if (error) {
    console.error("Load error:", error);

    container.innerHTML =
      "<p style='color:var(--text-muted);padding:20px;'>Could not load tournaments.</p>";

    return;
  }

  if (!data || data.length === 0) {
    container.innerHTML =
      "<p style='color:var(--text-muted);padding:20px;'>No active tournaments available</p>";

    return;
  }

  const tournamentIds = data.map(t => t.id);

  const [counts, matchesByTournament] = await Promise.all([
    getParticipantCounts(tournamentIds),
    getTournamentMatches(tournamentIds)
  ]);

  data.forEach(t => {
    const playerCount = counts[t.id] || 0;

    const matches = matchesByTournament[t.id] || [];

    const card = buildTournamentCard(
      t,
      playerCount,
      matches
    );

    container.appendChild(card);
  });
}

/* ───────────────────────────
   PAST TOURNAMENTS
─────────────────────────── */

async function loadMorePastTournaments() {
  if (pastLoading || !pastHasMore) return;

  pastLoading = true;

  const loadMoreBtn = document.getElementById("loadMorePastBtn");

  if (loadMoreBtn) {
    loadMoreBtn.disabled = true;
    loadMoreBtn.textContent = "Loading...";
  }

  const from = pastOffset;
  const to = pastOffset + PAST_CHUNK - 1;

  const { data, error } = await supabase
    .from("tournaments")
    .select("*")
    .eq("status", "completed")
    .order("start_date", { ascending: false })
    .range(from, to);

  if (error) {
    console.error("Past load error:", error);

    pastLoading = false;

    if (loadMoreBtn) {
      loadMoreBtn.textContent = "Load More";
    }

    return;
  }

  if (data && data.length > 0) {
    const counts = await getParticipantCounts(data.map(t => t.id));

    data.forEach(t => {
      const playerCount = counts[t.id] || 0;

      const card = buildTournamentCard(t, playerCount, []);

      allPastCards.push({
        element: card,
        tournamentId: t.id
      });
    });

    pastOffset += data.length;
  }

  if (!data || data.length < PAST_CHUNK) {
    pastHasMore = false;
  }

  pastLoading = false;

  renderPastTournaments();

  const pastSection = document.getElementById("pastTournamentSection");

  if (pastSection) {
    pastSection.style.display =
      allPastCards.length === 0 ? "none" : "";
  }
}

/* ───────────────────────────
   MATCH IDP DISPLAY
─────────────────────────── */

/*
  Each match has an IDP release time:
  10 minutes before its scheduled start.

  The first match is handled before it starts.
  After a match starts, the countdown targets
  the next match's IDP release time.
*/


function getMatchIdpContent(tournamentId, matches, tournament) {
  const now = Date.now();

  /*
    Backward compatibility for tournaments
    that do not have child match records.
  */
  if (!matches || matches.length === 0) {
    matches = [{
      tournament_id: tournament.id,
      match_number: 1,
      match_name: "Match 1",
      match_date: tournament.start_date,
      start_time: tournament.start_time,
      room_id: tournament.room_id,
      room_password: tournament.room_password
    }];
  }

  const sortedMatches = [...matches].sort(
    (a, b) => a.match_number - b.match_number
  );

  /*
    Find the first match that has not started yet.
    Only this match will be displayed.
  */
  const activeIndex = sortedMatches.findIndex(match => {
    const startTime = getIndiaDateTime(
      match.match_date,
      match.start_time
    );

    // If schedule is missing, keep this match visible.
    if (!startTime) return true;

    return now < startTime.getTime();
  });

  /*
    All matches have started.
  */
  if (activeIndex === -1) {
    return `
      <p style="font-weight:bold;">
        All Matches Started
      </p>
      <p style="color:var(--text-muted);">
        Stay tuned for results.
      </p>
    `;
  }

  const match = sortedMatches[activeIndex];

  const matchNumber = match.match_number || activeIndex + 1;

  const matchName = match.match_name
    ? ` - ${escapeHTML(match.match_name)}`
    : "";

  const startTime = getIndiaDateTime(
    match.match_date,
    match.start_time
  );

  // IDP is scheduled to become available 10 minutes before match start.
  const releaseTime = startTime
    ? startTime.getTime() - (10 * 60 * 1000)
    : null;

  const hasRoomId = Boolean(match.room_id);
  const hasPassword = Boolean(match.room_password);

  /*
    Case 1:
    Future match whose IDP release time has not arrived.
  */
  if (releaseTime && now < releaseTime) {

    // Match 1: show the normal waiting message.
    if (activeIndex === 0) {
      return `
        <div class="match-idp">
          <p style="font-weight:bold;margin-bottom:5px;">
            Match ${matchNumber}${matchName}
          </p>

          <p style="color:#00d4ff;">
            IDP will appear here.
          </p>
        </div>
      `;
    }

    // Match 2 or Match 3: show countdown to its IDP release.
    return `
      <div class="match-idp">
        <p style="font-weight:bold;margin-bottom:8px;">
          Match ${matchNumber}${matchName}
        </p>

        <p style="color:var(--text-muted);font-size:12px;">
          Match ${matchNumber} IDP will be available in:
        </p>

        <p class="countdown idp-countdown"
           style="color:var(--orange);font-weight:bold;">
          ${formatIdpCountdown(releaseTime - now)}
        </p>
      </div>
    `;
  }

  /*
    Case 2:
    IDP release time has arrived and room details exist.
  */
  if (hasRoomId && hasPassword) {
    return `
      <div class="match-idp">
        <p style="font-weight:bold;margin-bottom:8px;">
          Match ${matchNumber}${matchName}
        </p>

        <p>
          <strong>ID:</strong>
          ${escapeHTML(match.room_id)}
        </p>

        <p>
          <strong>PASS:</strong>
          ${escapeHTML(match.room_password)}
        </p>
      </div>
    `;
  }

  /*
    Case 3:
    IDP release time has arrived, but admin
    has not published the room details yet.
  */
  return `
    <div class="match-idp">
      <p style="font-weight:bold;margin-bottom:5px;">
        Match ${matchNumber}${matchName}
      </p>

      <p style="color:#00d4ff;">
        IDP will appear here.
      </p>
    </div>
  `;
}

/* ───────────────────────────
   IDP LIVE UPDATER
─────────────────────────── */

/*
  Update countdown every second.

  Fetch match details every 15 seconds so that
  newly shared IDPs appear without a page reload.
*/

function startMatchIdpUpdater(tournament, initialMatches) {
  const tournamentId = tournament.id;

  const section = document.getElementById(
    `idp-section-${tournamentId}`
  );

  if (!section) return;

  if (IDP_UPDATE_INTERVALS.has(tournamentId)) {
    clearInterval(IDP_UPDATE_INTERVALS.get(tournamentId));
  }

  if (IDP_REFRESH_INTERVALS.has(tournamentId)) {
    clearInterval(IDP_REFRESH_INTERVALS.get(tournamentId));
  }

  let matches = initialMatches || [];

  function updateDisplay() {
    const currentSection = document.getElementById(
      `idp-section-${tournamentId}`
    );

    if (!currentSection) return;

    currentSection.innerHTML = getMatchIdpContent(
      tournamentId,
      matches,
      tournament
    );
  }

  updateDisplay();

  const updateInterval = setInterval(() => {
    updateDisplay();
  }, 1000);

  IDP_UPDATE_INTERVALS.set(
    tournamentId,
    updateInterval
  );

  const refreshInterval = setInterval(async () => {
    const { data, error } = await supabase
      .from("tournament_matches")
      .select(`
        id,
        tournament_id,
        match_number,
        match_name,
        map,
        match_date,
        start_time,
        room_id,
        room_password,
        status
      `)
      .eq("tournament_id", tournamentId)
      .order("match_number", { ascending: true });

    if (error) {
      console.error("IDP refresh error:", error);
      return;
    }

    if (data && data.length > 0) {
      matches = data;
    }

    updateDisplay();
  }, 15000);

  IDP_REFRESH_INTERVALS.set(
    tournamentId,
    refreshInterval
  );
}

/* ───────────────────────────
   TOURNAMENT CARD
─────────────────────────── */

function buildTournamentCard(t, playerCount, matches = []) {
  const maxPlayers = t.max_players ?? 16;
  const isCompleted = t.status === "completed";

  /*
    Registration uses the parent tournament schedule.
    Individual IDPs use child match schedules.
  */

  const startDateTime = getIndiaDateTime(
    t.start_date,
    t.start_time
  );

  const now = new Date();

  const joinOpenTime = startDateTime
    ? new Date(startDateTime.getTime() - 20 * 60 * 1000)
    : null;

  const isFull = playerCount >= maxPlayers;

  const isLive = startDateTime
    ? now >= startDateTime
    : false;

  const isJoinOpen = joinOpenTime && startDateTime
    ? now >= joinOpenTime && now < startDateTime
    : false;

  const isBeforeJoin = joinOpenTime
    ? now < joinOpenTime
    : false;

  const userSlot = joinedMap[t.id];
  const userJoined = userSlot !== undefined;

  let buttonDisabled = false;
  let buttonText = "Join Tournament";
  let idpContent = "";

  if (userJoined && !isCompleted) {
    buttonDisabled = !isLive;
    buttonText = isLive ? "Watch Live" : "Joined ✓";

    idpContent = getMatchIdpContent(
      t.id,
      matches,
      t
    );
  } else if (!startDateTime) {
    buttonDisabled = true;

    idpContent =
      `<p style="color:var(--danger);">Schedule unavailable</p>`;
  } else if (isBeforeJoin) {
    buttonDisabled = true;

    idpContent = `
      <p class="countdown"
         id="timer-${t.id}">
      </p>

      <p style="color:var(--text-muted);font-size:12px;">
        Registration opens 20 minutes before tournament
      </p>
    `;
  } else if (isJoinOpen && !isFull && !userJoined) {
    buttonDisabled = false;

    idpContent =
      `<p style="color:var(--success);">Registration Open</p>`;
  } else if (isFull && !userJoined && !isLive) {
    buttonDisabled = true;

    idpContent =
      `<p style="color:var(--danger);">Tournament Full</p>`;
  } else if (isLive && !userJoined) {
    buttonDisabled = true;

    idpContent =
      `<p style="color:var(--danger);">Registration Closed</p>`;
  }

  if (isLive && !userJoined && !isCompleted) {
    buttonDisabled = true;
    buttonText = "Registration Closed";

    idpContent =
      `<p style="color:var(--danger);">Tournament Started</p>`;
  }

  if (isCompleted) {
    buttonDisabled = false;
    buttonText = "View Result";

    idpContent =
      `<p style="color:gold;">Tournament Completed</p>`;
  }

  const card = document.createElement("div");
  card.className = "tournament";

  card.innerHTML = `
    <div class="tournament-card">

      <div class="image-box">
        <img src="${getBannerByType(t.type)}"
             alt="${escapeHTML(t.type)} banner"
             loading="lazy">
      </div>

      <div class="details-box">
        <div class="detail">

          <div class="upper-card">
            <h2></h2>

            <div class="players">
              <span>Players Joined</span>
              <p>${playerCount} / ${maxPlayers}</p>
            </div>
          </div>

          <span>Details</span>

          <p class="description"></p>

          <div id="bar">
            <p id="time">
              ${formatIndiaDateTime(startDateTime)}
            </p>

            <p id="status"></p>
          </div>

          <div class="bottom-card">

            <div class="fee">
              ${
                userJoined
                  ? `
                    <span>Your Slot</span>
                    <p style="color:var(--success);font-weight:bold;">
                      ${userSlot}
                    </p>
                  `
                  : `
                    <span>Registration Fee</span>
                    <p>
                      ${t.entry_points === 0
                        ? "Free"
                        : t.entry_points + " TC"}
                    </p>
                  `
              }
            </div>

            <div class="idp"
                 id="idp-section-${t.id}">
              ${idpContent}
            </div>

          </div>

          <button class="join-btn"
                  data-id="${t.id}"
                  ${buttonDisabled ? "disabled" : ""}>
          </button>

        </div>
      </div>
    </div>
  `;

  card.querySelector("h2").textContent = t.title || "";

  card.querySelector(".description").textContent =
    t.description || "";

  card.querySelector("#status").textContent =
    (t.status || "").toUpperCase();

  card.querySelector(".join-btn").textContent = buttonText;

  // Live → YouTube redirect
  if (isLive && !isCompleted && userJoined) {
    const liveBtn = card.querySelector(".join-btn");

    liveBtn.style.cssText =
      "background:#ff0000;color:#fff;";

    liveBtn.dataset.action = "watch-live";
  }

  // Completed → Results page
  if (isCompleted) {
    const resultBtn = card.querySelector(".join-btn");

    resultBtn.style.cssText =
      "background:#1e90ff;color:#fff;border:none;";
  }

  // Registration countdown
  if (isBeforeJoin && !userJoined) {
    startCountdown(t.id, joinOpenTime);
  }

  // Update IDP and countdown for joined users
  if (userJoined && !isCompleted) {
    requestAnimationFrame(() => {
      startMatchIdpUpdater(t, matches);
    });
  }

  return card;
}

/* ───────────────────────────
   HTML ESCAPE
─────────────────────────── */

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}

/* ───────────────────────────
   REGISTRATION COUNTDOWN
─────────────────────────── */

function startCountdown(tournamentId, joinOpenTime) {
  requestAnimationFrame(() => {
    const el = document.getElementById(`timer-${tournamentId}`);

    if (!el) return;

    if (COUNTDOWN_INTERVALS.has(tournamentId)) {
      clearInterval(COUNTDOWN_INTERVALS.get(tournamentId));
    }

    function updateTimer() {
      const now = new Date();
      const diff = joinOpenTime.getTime() - now.getTime();

      if (diff <= 0) {
        clearInterval(COUNTDOWN_INTERVALS.get(tournamentId));
        COUNTDOWN_INTERVALS.delete(tournamentId);

        location.reload();
        return;
      }

      const days = Math.floor(
        diff / (1000 * 60 * 60 * 24)
      );

      const hours = Math.floor(
        (diff / (1000 * 60 * 60)) % 24
      );

      const minutes = Math.floor(
        (diff / (1000 * 60)) % 60
      );

      const seconds = Math.floor(
        (diff / 1000) % 60
      );

      if (days > 0) {
        el.textContent = `Opens in ${days}d ${hours}h`;
      } else if (hours > 0) {
        el.textContent = `Opens in ${hours}h ${minutes}m`;
      } else {
        el.textContent =
          `Registration opens in ${minutes}m ${seconds}s`;
      }
    }

    updateTimer();

    const interval = setInterval(updateTimer, 1000);

    COUNTDOWN_INTERVALS.set(tournamentId, interval);
  });
}

/* ───────────────────────────
   JOIN BUTTON CLICK
─────────────────────────── */

async function handleJoinClick(btn) {
  const tournamentId = btn.dataset.id;

  if (btn.dataset.action === "watch-live") {
    window.open(
      "https://youtube.com/@lusogaming?si=2LPftdAmWbC3czgp",
      "_blank"
    );

    return;
  }

  if (btn.textContent.includes("View Result")) {
    window.location.href = `/teams.html?id=${tournamentId}`;
    return;
  }

  const { data: { session } } = await supabase.auth.getSession();

  if (!session) {
    alert("Please login to join");
    window.location.href = "/login.html";
    return;
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("team_name, in_game_name, points")
    .eq("id", session.user.id)
    .single();

  if (profileError) {
    alert("Error loading profile");
    return;
  }

  if (!profile.team_name || !profile.in_game_name) {
    alert("Please fill Team Name & IGN in Dashboard to join tournament");
    window.location.href = "/dashboard.html";
    return;
  }

  // Verify tournament tier
  const { data: tournament, error: tournamentError } = await supabase
    .from("tournaments")
    .select("type")
    .eq("id", tournamentId)
    .single();

  if (tournamentError) {
    alert("Unable to verify tournament requirements.");
    return;
  }

  // Elite = Free
  if (
    tournament.type === "pro" &&
    (profile.points || 0) < 100
  ) {
    alert("Sorry, You don't have enough points to join.");
    return;
  }

  if (
    tournament.type === "legend" &&
    (profile.points || 0) < 200
  ) {
    alert("You need at least 200 points to join Legend tournaments.");
    return;
  }

  btn.disabled = true;
  btn.textContent = "Joining...";

  const { data, error } = await supabase.rpc("join_tournament", {
    p_tournament_id: tournamentId
  });

  if (error) {
    alert(error.message);

    btn.disabled = false;
    btn.textContent = "Join Tournament";

    return;
  }

  if (data !== "Joined Successfully") {
    alert(data || "Unable to join tournament.");

    btn.disabled = false;
    btn.textContent = "Join Tournament";

    return;
  }

  alert("Joined Successfully!");
  location.reload();
}

/* ───────────────────────────
   RENDER PAST
─────────────────────────── */

function renderPastTournaments() {
  const pastContainer = document.getElementById("pastTournamentList");

  if (!pastContainer) return;

  pastContainer.innerHTML = "";

  const filtered = currentPastFilter === "all"
    ? allPastCards
    : allPastCards.filter(t =>
        myTournamentIds.has(t.tournamentId)
      );

  if (filtered.length === 0) {
    pastContainer.innerHTML = `
      <div class="no-data">
        <p>No tournaments found</p>
      </div>
    `;
  } else {
    filtered.forEach(t => {
      pastContainer.appendChild(t.element);
    });
  }

  renderLoadMoreButton();
}

function renderLoadMoreButton() {
  const pastSection = document.getElementById("pastTournamentSection");

  if (!pastSection) return;

  let wrap = document.getElementById("loadMorePastWrap");

  if (!pastHasMore) {
    if (wrap) wrap.remove();
    return;
  }

  if (!wrap) {
    wrap = document.createElement("div");
    wrap.id = "loadMorePastWrap";
    wrap.className = "load-more-wrap";

    wrap.innerHTML = `
      <button id="loadMorePastBtn"
              class="load-more-btn">
        Load More
      </button>
    `;

    pastSection.appendChild(wrap);
  } else {
    pastSection.appendChild(wrap);
  }

  const btn = document.getElementById("loadMorePastBtn");

  if (btn) {
    btn.disabled = pastLoading;
    btn.textContent = pastLoading ? "Loading..." : "Load More";
  }
}

function setActiveBtn(id) {
  ["allPastBtn", "myPastBtn"].forEach(b => {
    document.getElementById(b)?.classList.remove("active");
  });

  document.getElementById(id)?.classList.add("active");
}

/* ───────────────────────────
   SKELETONS
─────────────────────────── */

function showActiveSkeleton() {
  const container = document.getElementById("tournamentList");

  if (!container) return;

  container.innerHTML = "";

  for (let i = 0; i < 3; i++) {
    container.appendChild(createSkeletonCard());
  }
}

function showPastSkeleton() {
  const pastContainer = document.getElementById("pastTournamentList");

  if (!pastContainer) return;

  pastContainer.innerHTML = "";

  for (let i = 0; i < 3; i++) {
    pastContainer.appendChild(createSkeletonCard());
  }
}

function createSkeletonCard() {
  const card = document.createElement("div");

  card.className = "tournament";

  card.innerHTML = `
    <div class="tournament-card">

      <div class="image-box">
        <div class="skeleton sk-img"></div>
      </div>

      <div class="details-box">
        <div class="detail">

          <div class="upper-card">
            <div class="skeleton sk-title"></div>

            <div class="players">
              <div class="skeleton sk-small"></div>
              <div class="skeleton sk-small"></div>
            </div>
          </div>

          <div class="skeleton sk-desc"></div>

          <div id="bar">
            <div class="skeleton sk-small"></div>
            <div class="skeleton sk-small"></div>
          </div>

          <div class="bottom-card">
            <div class="skeleton sk-small"></div>
            <div class="skeleton sk-small"></div>
          </div>

          <div class="skeleton sk-btn"></div>

        </div>
      </div>
    </div>
  `;

  return card;
}

/* ───────────────────────────
   FILTER SLIDER
─────────────────────────── */

function moveSlider(activeBtn) {
  const slider = document.querySelector(".filter-slider");

  if (!slider || !activeBtn) return;

  const btnRect = activeBtn.getBoundingClientRect();
  const parentRect = activeBtn.parentElement.getBoundingClientRect();

  slider.style.width = btnRect.width + "px";

  slider.style.transform =
    `translateX(${btnRect.left - parentRect.left}px)`;
}
