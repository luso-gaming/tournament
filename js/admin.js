
import { supabase } from "/js/supabase.js";

/* =====================================================
   COMMON HELPERS
===================================================== */

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}

function getLocalDateString(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function parseLocalDateTime(dateValue, timeValue) {
  if (!dateValue || !timeValue) return null;

  const [year, month, day] = dateValue.split("-").map(Number);
  const [hour, minute, second = 0] = timeValue.split(":").map(Number);

  if (!year || !month || !day || Number.isNaN(hour) || Number.isNaN(minute)) {
    return null;
  }

  return new Date(year, month - 1, day, hour, minute, second);
}

function showError(message) {
  alert(message);
}

function statusColor(status) {
  if (status === "live") return "#4ade80";
  if (status === "completed") return "#9b9aa3";
  return "#DAFF02";
}

/* =====================================================
   CHECK ADMIN
===================================================== */


async function checkAdmin() {
  const {
    data: { session },
    error: sessionError
  } = await supabase.auth.getSession();

  if (sessionError || !session) {
    window.location.href = "/login.html";
    return;
  }

  const { data: isAdmin, error: adminError } = await supabase.rpc(
    "is_authorized_admin"
  );

  if (adminError || isAdmin !== true) {
    window.location.href = "/";
    return;
  }

  const emailElement = document.getElementById("adminEmail");

  if (emailElement) {
    emailElement.textContent = session.user.email || "Admin";
  }

  loadTournaments();
}

/* =====================================================
   TOURNAMENT LIST
===================================================== */

const TOURNAMENT_PAGE_SIZE = 10;

let tournamentOffset = 0;
let tournamentHasMore = true;
let tournamentLoading = false;
let tournamentFilter = "today";
let tournamentLoadVersion = 0;

const tournamentContainer = document.getElementById("tournamentsContainer");
const tournamentLoadingMessage = document.getElementById("tournamentLoading");
const tournamentEndMessage = document.getElementById("tournamentEndMessage");
const selectedDateWrapper = document.getElementById("selectedDateWrapper");
const tournamentDateInput = document.getElementById("tournamentDate");

function getCurrentWeekRange() {
  const today = new Date();
  const monday = new Date(today);
  const day = monday.getDay();

  monday.setDate(monday.getDate() - (day === 0 ? 6 : day - 1));

  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);

  return {
    start: getLocalDateString(monday),
    end: getLocalDateString(sunday)
  };
}

async function loadTournaments() {
  if (!tournamentContainer) return;

  tournamentLoadVersion++;
  tournamentOffset = 0;
  tournamentHasMore = true;
  tournamentLoading = false;

  tournamentContainer.innerHTML = "";

  if (tournamentEndMessage) tournamentEndMessage.hidden = true;

  await loadMoreTournaments(tournamentLoadVersion);
}

async function loadMoreTournaments(version = tournamentLoadVersion) {
  if (tournamentLoading || !tournamentHasMore || !tournamentContainer) return;

  tournamentLoading = true;

  if (tournamentLoadingMessage) tournamentLoadingMessage.hidden = false;

  try {
    let query = supabase
      .from("tournaments")
      .select("*")
      .order("start_date", { ascending: false })
      .order("start_time", { ascending: false })
      .order("id", { ascending: false });

    if (tournamentFilter === "today") {
      query = query.eq("start_date", getLocalDateString());
    } else if (tournamentFilter === "week") {
      const week = getCurrentWeekRange();
      query = query.gte("start_date", week.start).lte("start_date", week.end);
    } else if (tournamentFilter === "date") {
      const selectedDate = tournamentDateInput?.value;

      if (!selectedDate) {
        tournamentContainer.innerHTML = "<p style='padding:12px;'>Please select a date.</p>";
        tournamentHasMore = false;
        return;
      }

      query = query.eq("start_date", selectedDate);
    }

    const { data, error } = await query.range(
      tournamentOffset,
      tournamentOffset + TOURNAMENT_PAGE_SIZE - 1
    );

    if (version !== tournamentLoadVersion) return;
    if (error) throw error;

    if (!data || data.length === 0) {
      tournamentHasMore = false;

      if (tournamentOffset === 0) {
        tournamentContainer.innerHTML =
          "<p style='color:var(--text-faint);font-size:13px;padding:12px;'>No tournaments found</p>";
      }

      if (tournamentEndMessage) tournamentEndMessage.hidden = false;
      return;
    }

    // Fetch every child match belonging to this page of tournaments.
    const tournamentIds = data.map(t => t.id);

    const { data: matches, error: matchesError } = await supabase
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

    if (version !== tournamentLoadVersion) return;
    if (matchesError) throw matchesError;

    const matchesByTournament = new Map();

    (matches || []).forEach(match => {
      if (!matchesByTournament.has(match.tournament_id)) {
        matchesByTournament.set(match.tournament_id, []);
      }

      matchesByTournament.get(match.tournament_id).push(match);
    });

    data.forEach(t => {
      const childMatches = matchesByTournament.get(t.id) || [];

      const div = document.createElement("div");
      div.className = "tournament";

      const tournamentStatusColor = statusColor(t.status);

      const matchHTML = childMatches.length
        ? childMatches.map(match => `
          <div class="admin-match-card">
            <div class="admin-match-heading">
              <strong>
                ${escapeHTML(match.match_name || `Match ${match.match_number}`)}
              </strong>
              <span style="color:${statusColor(match.status)};font-weight:600;">
                ${escapeHTML((match.status || "upcoming").toUpperCase())}
              </span>
            </div>

            <div class="details">
              🗺 Map: ${escapeHTML(match.map || "—")}
              &nbsp;·&nbsp;
              📅 ${escapeHTML(match.match_date || "—")}
              &nbsp;·&nbsp;
              ⏰ ${escapeHTML(match.start_time || "—")}
            </div>

            <div class="details">
              🔑 Room ID:
              <strong>${escapeHTML(match.room_id || "—")}</strong>
              &nbsp; Pass:
              <strong>${escapeHTML(match.room_password || "—")}</strong>
            </div>

            <div class="tournament-actions">
              <button
                class="edit edit-match-btn"
                data-match-id="${escapeHTML(match.id)}"
              >
                ✏️ Edit Match
              </button>
            </div>
          </div>
        `).join("")
        : `
          <div class="admin-match-card">
            <div class="details">
              No individual matches found for this tournament.
            </div>
          </div>
        `;

      div.innerHTML = `
        <div class="details title">
          ${escapeHTML(t.title || "Untitled Tournament")}
        </div>

        <div class="details">
          📅 Tournament Start: ${escapeHTML(t.start_date || "—")}
          &nbsp;·&nbsp;
          ⏰ ${escapeHTML(t.start_time || "—")}
        </div>

        <div class="details">
          🏷 ${escapeHTML((t.type || "elite").toUpperCase())}
          &nbsp;·&nbsp;
          <span style="color:${tournamentStatusColor};font-weight:600;">
            ${escapeHTML((t.status || "upcoming").toUpperCase())}
          </span>
        </div>

        <div class="details">
          🎮 Total Matches: ${childMatches.length || Number(t.match_count || 1)}
          &nbsp;·&nbsp;
          👥 Maximum Teams: ${escapeHTML(t.max_players || "—")}
        </div>

        <div class="admin-matches-container">
          <div class="admin-matches-title">MATCH DETAILS</div>
          ${matchHTML}
        </div>

        <div class="tournament-actions">
          <button class="edit edit-btn" data-id="${escapeHTML(t.id)}">
            ✏️ Edit Tournament
          </button>

          <button class="edit edit-status-btn" data-id="${escapeHTML(t.id)}">
            🔄 Tournament Status
          </button>

          <button class="edit delete-btn" data-id="${escapeHTML(t.id)}">
            🗑 Delete Tournament
          </button>
        </div>
      `;

      tournamentContainer.appendChild(div);
    });

    tournamentOffset += data.length;
    tournamentHasMore = data.length === TOURNAMENT_PAGE_SIZE;

    if (!tournamentHasMore && tournamentEndMessage) {
      tournamentEndMessage.hidden = false;
    }

  } catch (error) {
    console.error("Tournament loading error:", error);

    if (version === tournamentLoadVersion) {
      tournamentContainer.insertAdjacentHTML(
        "beforeend",
        `<p style="padding:12px;color:#ef4444;">
          Could not load tournaments: ${escapeHTML(error.message)}
        </p>`
      );
    }

  } finally {
    if (version === tournamentLoadVersion) {
      tournamentLoading = false;

      if (tournamentLoadingMessage) {
        tournamentLoadingMessage.hidden = true;
      }
    }
  }
}

/* =====================================================
   TOURNAMENT FILTERS
===================================================== */

document.querySelectorAll(".filter-btn").forEach(button => {
  button.addEventListener("click", () => {
    tournamentFilter = button.dataset.filter;

    document.querySelectorAll(".filter-btn").forEach(btn => {
      btn.classList.remove("active");
    });

    button.classList.add("active");

    if (selectedDateWrapper) {
      selectedDateWrapper.hidden = tournamentFilter !== "date";
    }

    if (tournamentFilter === "date" && !tournamentDateInput?.value) {
      tournamentContainer.innerHTML = "<p style='padding:12px;'>Please select a date.</p>";
      tournamentOffset = 0;
      tournamentHasMore = false;

      if (tournamentEndMessage) tournamentEndMessage.hidden = true;
      return;
    }

    loadTournaments();
  });
});

tournamentDateInput?.addEventListener("change", () => {
  if (tournamentDateInput.value) loadTournaments();
});

/* =====================================================
   INFINITE SCROLL
===================================================== */

window.addEventListener("scroll", () => {
  const nearBottom =
    window.innerHeight + window.scrollY >=
    document.documentElement.scrollHeight - 250;

  if (nearBottom) loadMoreTournaments();
});

/* =====================================================
   MODAL HELPERS
===================================================== */

function openModal(id) {
  const modal = document.getElementById(id);

  if (modal) {
    modal.style.display = "flex";
    document.body.style.overflow = "hidden";
  }
}

function closeModal(id) {
  const modal = document.getElementById(id);

  if (modal) {
    modal.style.display = "none";
    document.body.style.overflow = "";
  }
}

document.addEventListener("click", e => {
  if (e.target.classList.contains("modal-close")) {
    const modalId = e.target.dataset.modal;
    if (modalId) closeModal(modalId);
  }

  if (e.target.classList.contains("modal-overlay")) {
    closeModal(e.target.id);
  }
});

document.addEventListener("keydown", e => {
  if (e.key === "Escape") {
    ["modalEditAll", "modalEditIDP", "modalEditStatus", "modalEditMatch"]
      .forEach(closeModal);
  }
});

/* =====================================================
   TOURNAMENT ACTIONS
===================================================== */

tournamentContainer?.addEventListener("click", async e => {
  const matchButton = e.target.closest(".edit-match-btn");

  if (matchButton) {
    const matchId = matchButton.dataset.matchId;

    const { data, error } = await supabase
      .from("tournament_matches")
      .select("*")
      .eq("id", matchId)
      .single();

    if (error || !data) {
      showError("Could not load match details.");
      return;
    }

    document.getElementById("editMatchId").value = data.id;
    document.getElementById("editMatchName").value = data.match_name || "";
    document.getElementById("editMatchMap").value = data.map || "Erangel";
    document.getElementById("editMatchDate").value = data.match_date || "";
    document.getElementById("editMatchTime").value = data.start_time || "";
    document.getElementById("editMatchRoomId").value = data.room_id || "";
    document.getElementById("editMatchRoomPassword").value = data.room_password || "";
    document.getElementById("editMatchStatus").value = data.status || "upcoming";

    openModal("modalEditMatch");
    return;
  }

  const button = e.target.closest("button[data-id]");
  if (!button) return;

  const id = button.dataset.id;

  if (button.classList.contains("delete-btn")) {
    if (!confirm("Are you sure you want to delete this tournament? Its related records may also be affected by database constraints.")) {
      return;
    }

    const { error } = await supabase
      .from("tournaments")
      .delete()
      .eq("id", id);

    if (error) {
      showError(error.message);
    } else {
      await loadTournaments();
    }
  }

  else if (button.classList.contains("edit-btn")) {
    const { data, error } = await supabase
      .from("tournaments")
      .select("*")
      .eq("id", id)
      .single();

    if (error || !data) {
      showError("Could not load tournament.");
      return;
    }

    document.getElementById("editAllId").value = id;
    document.getElementById("editAllTitle").value = data.title || "";
    document.getElementById("editAllDesc").value = data.description || "";
    document.getElementById("editAllDate").value = data.start_date || "";
    document.getElementById("editAllTime").value = data.start_time || "";
    document.getElementById("editAllType").value = data.type || "elite";
    document.getElementById("editAllStatus").value = data.status || "upcoming";

    openModal("modalEditAll");
  }

  else if (button.classList.contains("edit-status-btn")) {
    const { data, error } = await supabase
      .from("tournaments")
      .select("title, status")
      .eq("id", id)
      .single();

    if (error || !data) {
      showError("Could not load tournament status.");
      return;
    }

    document.getElementById("editStatusId").value = id;
    document.getElementById("editStatusTournamentName").textContent = data.title || "—";

    document.querySelectorAll('input[name="newStatus"]').forEach(radio => {
      radio.checked = radio.value === data.status;
    });

    openModal("modalEditStatus");
  }
});

/* =====================================================
   SAVE EDIT TOURNAMENT
===================================================== */

document.getElementById("saveEditAll")?.addEventListener("click", async () => {
  const id = document.getElementById("editAllId").value;
  const title = document.getElementById("editAllTitle").value.trim();

  if (!title) {
    showError("Tournament name is required.");
    return;
  }

  const { error } = await supabase
    .from("tournaments")
    .update({
      title,
      description: document.getElementById("editAllDesc").value,
      type: document.getElementById("editAllType").value,
      status: document.getElementById("editAllStatus").value,
      start_date: document.getElementById("editAllDate").value,
      start_time: document.getElementById("editAllTime").value
    })
    .eq("id", id);

  if (error) {
    showError(error.message);
    return;
  }

  closeModal("modalEditAll");
  await loadTournaments();
});

/* =====================================================
   SAVE INDIVIDUAL MATCH
===================================================== */

document.getElementById("saveEditMatch")?.addEventListener("click", async () => {
  const id = document.getElementById("editMatchId").value;

  const matchName = document.getElementById("editMatchName").value.trim();
  const map = document.getElementById("editMatchMap").value;
  const matchDate = document.getElementById("editMatchDate").value;
  const startTime = document.getElementById("editMatchTime").value;
  const roomId = document.getElementById("editMatchRoomId").value.trim();
  const roomPassword = document.getElementById("editMatchRoomPassword").value.trim();
  const status = document.getElementById("editMatchStatus").value;

  if (!matchName || !map || !matchDate || !startTime) {
    showError("Please complete match name, map, date and time.");
    return;
  }

  const saveButton = document.getElementById("saveEditMatch");
  saveButton.disabled = true;
  saveButton.textContent = "Saving...";

  try {
    const { error } = await supabase
      .from("tournament_matches")
      .update({
        match_name: matchName,
        map,
        match_date: matchDate,
        start_time: startTime,
        room_id: roomId || null,
        room_password: roomPassword || null,
        status
      })
      .eq("id", id);

    if (error) throw error;

    closeModal("modalEditMatch");
    await loadTournaments();

    // Refresh the results date list if the Results section is open.
    if (resultDateInput?.value) {
      await loadResultTournamentsByDate(resultDateInput.value);
    }

    alert("Match details updated successfully!");

  } catch (error) {
    console.error(error);
    showError("Could not update match: " + error.message);

  } finally {
    saveButton.disabled = false;
    saveButton.textContent = "Save Match";
  }
});

/* =====================================================
   SAVE EDIT STATUS
===================================================== */

document.getElementById("saveEditStatus")?.addEventListener("click", async () => {
  const id = document.getElementById("editStatusId").value;
  const selected = document.querySelector('input[name="newStatus"]:checked');

  if (!selected) {
    showError("Please select a status.");
    return;
  }

  const { error } = await supabase
    .from("tournaments")
    .update({ status: selected.value })
    .eq("id", id);

  if (error) {
    showError(error.message);
    return;
  }

  closeModal("modalEditStatus");
  await loadTournaments();
});

/* =====================================================
   MULTI-MATCH FORM
===================================================== */

const matchCountSelect = document.getElementById("matchCount");
const matchFieldsContainer = document.getElementById("matchFields");

function generateMatchFields() {
  if (!matchCountSelect || !matchFieldsContainer) return;

  const count = Number(matchCountSelect.value);
  matchFieldsContainer.innerHTML = "";

  for (let i = 1; i <= count; i++) {
    const matchCard = document.createElement("div");
    matchCard.className = "match-form-card";

    matchCard.innerHTML = `
      <h3>Match ${i}</h3>

      <div class="field">
        <label>Match Name</label>
        <input type="text" class="match-name" value="Match ${i}" required />
      </div>

      <div class="field">
        <label>Map</label>
        <select class="match-map" required>
          <option value="">Select Map</option>
          <option value="Erangel">Erangel</option>
          <option value="Miramar">Miramar</option>
          <option value="Rondo">Rondo</option>
        </select>
      </div>

      <div class="field-row">
        <div class="field">
          <label>Date</label>
          <input type="date" class="match-date" required />
        </div>

        <div class="field">
          <label>Time</label>
          <input type="time" class="match-time" required />
        </div>
      </div>

      <div class="field-row">
        <div class="field">
          <label>Room ID</label>
          <input type="text" class="match-room-id" placeholder="Optional" />
        </div>

        <div class="field">
          <label>Room Password</label>
          <input type="text" class="match-room-password" placeholder="Optional" />
        </div>
      </div>
    `;

    matchFieldsContainer.appendChild(matchCard);
  }
}

if (matchCountSelect && matchFieldsContainer) {
  generateMatchFields();
  matchCountSelect.addEventListener("change", generateMatchFields);
}

/* =====================================================
   CREATE MULTI-MATCH TOURNAMENT
===================================================== */

document.getElementById("tournamentForm")?.addEventListener("submit", async e => {
  e.preventDefault();

  const form = e.target;
  const submitButton = form.querySelector('[type="submit"]');

  if (submitButton.disabled) return;

  const title = form.elements.namedItem("title").value.trim();
  const description = form.elements.namedItem("description").value.trim();
  const type = form.elements.namedItem("type").value;
  const maxPlayers = Number(form.elements.namedItem("max_players").value);
  const prizePool = form.elements.namedItem("prize_pool").value.trim();
  const matchCount = Number(form.elements.namedItem("match_count").value);

  const entryPointsByType = {
    elite: 0,
    pro: 100,
    legend: 200
  };

  if (!title) {
    showError("Tournament name is required.");
    return;
  }

  if (!Number.isInteger(maxPlayers) || maxPlayers < 1) {
    showError("Maximum teams must be at least 1.");
    return;
  }

  if (![1, 2, 3].includes(matchCount)) {
    showError("Select between 1 and 3 matches.");
    return;
  }

  const matchCards = matchFieldsContainer.querySelectorAll(".match-form-card");

  if (matchCards.length !== matchCount) {
    showError("Match fields are missing. Please select the match count again.");
    return;
  }

  const matches = [];

  for (let i = 0; i < matchCards.length; i++) {
    const card = matchCards[i];

    const matchName = card.querySelector(".match-name").value.trim();
    const map = card.querySelector(".match-map").value;
    const matchDate = card.querySelector(".match-date").value;
    const startTime = card.querySelector(".match-time").value;
    const roomId = card.querySelector(".match-room-id").value.trim();
    const roomPassword = card.querySelector(".match-room-password").value.trim();

    if (!matchDate || !startTime || !map) {
      showError(`Please complete the map, date and time for Match ${i + 1}.`);
      return;
    }

    matches.push({
      match_name: matchName || `Match ${i + 1}`,
      map,
      match_date: matchDate,
      start_time: startTime,
      room_id: roomId || null,
      room_password: roomPassword || null
    });
  }

  const {
    data: { session },
    error: sessionError
  } = await supabase.auth.getSession();

  if (sessionError || !session) {
    showError("Not logged in.");
    return;
  }

  submitButton.disabled = true;
  submitButton.textContent = "Creating Tournament...";

  try {
    const { data, error } = await supabase.rpc("create_multi_match_tournament", {
      p_title: title,
      p_description: description || null,
      p_type: type,
      p_entry_points: entryPointsByType[type],
      p_max_players: maxPlayers,
      p_prize_pool: prizePool || null,
      p_season_id: null,
      p_event_category: "tournament",
      p_matches: matches
    });

    if (error) throw error;
    if (!data) throw new Error("Tournament creation did not return an ID.");

    alert("Multi-match tournament created successfully!");

    form.reset();
    generateMatchFields();
    await loadTournaments();

  } catch (error) {
    console.error("Tournament creation error:", error);
    showError(error.message || "Could not create tournament.");

  } finally {
    submitButton.disabled = false;
    submitButton.textContent = "Create Tournament";
  }
});

/* =====================================================
   NAVIGATION
===================================================== */

const createSection = document.getElementById("createSection");
const resultSection = document.getElementById("resultSection");
const seasonSection = document.getElementById("seasonSection");

const navCreate = document.getElementById("navCreate");
const navResults = document.getElementById("navResults");
const navSeason = document.getElementById("navSeason");

function setActiveNavigation(activeButton) {
  [navCreate, navResults, navSeason].forEach(button => {
    button?.classList.remove("active");
  });

  activeButton?.classList.add("active");
}

function showSection(section, activeButton) {
  if (createSection) createSection.style.display = section === createSection ? "block" : "none";
  if (resultSection) resultSection.style.display = section === resultSection ? "block" : "none";
  if (seasonSection) seasonSection.style.display = section === seasonSection ? "block" : "none";

  setActiveNavigation(activeButton);
}

navCreate?.addEventListener("click", () => {
  showSection(createSection, navCreate);
});

navResults?.addEventListener("click", () => {
  showSection(resultSection, navResults);
  setTodayDate();
});

navSeason?.addEventListener("click", () => {
  showSection(seasonSection, navSeason);
  loadSeasonData();
});

/* =====================================================
   BGMI POINT SYSTEM
===================================================== */

const placementPoints = {
  1: 10,
  2: 8,
  3: 6,
  4: 4,
  5: 2,
  6: 1,
  7: 1,
  8: 1,
  9: 1,
  10: 1
};

function calculateTotalPoints(kills, placement) {
  return kills + (placementPoints[placement] || 0);
}

/* =====================================================
   MATCH RESULTS - ELEMENTS AND STATE
===================================================== */

const resultDateInput = document.getElementById("resultDate");
const resultTournamentSelect = document.getElementById("resultTournamentSelect");
const resultMatchSelect = document.getElementById("resultMatchSelect");
const resultTableBody = document.querySelector("#resultTable tbody");
const saveResultsButton = document.getElementById("saveResultsBtn");
const matchResultInfo = document.getElementById("matchResultInfo");
const resultLockMessage = document.getElementById("resultLockMessage");
const resultEmptyMessage = document.getElementById("resultEmptyMessage");

let availableMatches = [];
let selectedMatch = null;
let currentResultRows = [];
let resultsUnlocked = false;
let resultsClockInterval = null;
let resultRequestVersion = 0;

function getDirtyResultRows() {
  if (!resultTableBody) return [];

  return [...resultTableBody.querySelectorAll("tr")]
    .filter(row => row.dataset.dirty === "true");
}

function updateSaveButtonState() {
  if (!saveResultsButton) return;

  saveResultsButton.disabled =
    !resultsUnlocked || getDirtyResultRows().length === 0;
}

function clearResultTable(message = "No match selected.") {
  if (resultTableBody) resultTableBody.innerHTML = "";

  if (resultEmptyMessage) {
    resultEmptyMessage.textContent = message;
    resultEmptyMessage.hidden = false;
  }

  if (saveResultsButton) saveResultsButton.disabled = true;

  currentResultRows = [];
}

function setResultInputsDisabled(disabled) {
  document.querySelectorAll("#resultTable input").forEach(input => {
    input.disabled = disabled;
  });

  updateSaveButtonState();
}

function updateResultLockState() {
  if (!selectedMatch) {
    resultsUnlocked = false;

    if (resultLockMessage) resultLockMessage.hidden = false;

    updateSaveButtonState();
    return;
  }

  const startDateTime = parseLocalDateTime(
    selectedMatch.match_date,
    selectedMatch.start_time
  );

  resultsUnlocked = Boolean(startDateTime && new Date() >= startDateTime);

  if (resultLockMessage) resultLockMessage.hidden = resultsUnlocked;

  setResultInputsDisabled(!resultsUnlocked);

  if (matchResultInfo) {
    const dateTimeText = `${selectedMatch.match_date} ${selectedMatch.start_time}`;
    const statusText = resultsUnlocked
      ? "RESULT ENTRY UNLOCKED"
      : "WAITING FOR MATCH START";

    matchResultInfo.textContent =
      `${selectedMatch.match_name || "Match"} · ` +
      `${selectedMatch.map || "Map not specified"} · ` +
      `Scheduled: ${dateTimeText} · ${statusText}`;
  }
}

function startResultClock() {
  if (resultsClockInterval) clearInterval(resultsClockInterval);

  updateResultLockState();

  resultsClockInterval = setInterval(() => {
    if (selectedMatch) updateResultLockState();
  }, 1000);
}

/* =====================================================
   RESULTS - DATE SET
===================================================== */

function setTodayDate() {
  if (!resultDateInput) return;

  const today = getLocalDateString();
  resultDateInput.value = today;

  loadResultTournamentsByDate(today);
}

/* =====================================================
   LOAD MATCHES FOR SELECTED DATE
===================================================== */

async function loadResultTournamentsByDate(date) {
  resultRequestVersion++;
  const requestVersion = resultRequestVersion;

  clearResultTable("Select a tournament and match.");

  selectedMatch = null;
  availableMatches = [];

  if (resultsClockInterval) {
    clearInterval(resultsClockInterval);
    resultsClockInterval = null;
  }

  if (resultMatchSelect) {
    resultMatchSelect.innerHTML = '<option value="">Select match</option>';
    resultMatchSelect.disabled = true;
  }

  if (resultTournamentSelect) {
    resultTournamentSelect.innerHTML = '<option value="">Loading tournaments...</option>';
  }

  if (!date) {
    if (resultTournamentSelect) {
      resultTournamentSelect.innerHTML = '<option value="">Select tournament</option>';
    }
    return;
  }

  const { data: matches, error } = await supabase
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
    .eq("match_date", date)
    .order("start_time", { ascending: true });

  if (requestVersion !== resultRequestVersion) return;

  if (error) {
    console.error("Could not load matches:", error);

    if (resultTournamentSelect) {
      resultTournamentSelect.innerHTML = '<option value="">Could not load tournaments</option>';
    }

    showError("Could not load matches: " + error.message);
    return;
  }

  availableMatches = matches || [];

  if (availableMatches.length === 0) {
    if (resultTournamentSelect) {
      resultTournamentSelect.innerHTML = '<option value="">No tournaments on this date</option>';
    }

    clearResultTable("No matches scheduled for this date.");

    if (matchResultInfo) {
      matchResultInfo.textContent = "No matches found for the selected date.";
    }

    return;
  }

  const tournamentIds = [...new Set(availableMatches.map(match => match.tournament_id))];

  const { data: tournaments, error: tournamentError } = await supabase
    .from("tournaments")
    .select("id, title")
    .in("id", tournamentIds);

  if (requestVersion !== resultRequestVersion) return;

  if (tournamentError) {
    console.error(tournamentError);
    showError("Could not load tournament names.");
    return;
  }

  const tournamentMap = new Map(
    (tournaments || []).map(tournament => [tournament.id, tournament])
  );

  const orderedTournaments = tournamentIds
    .map(id => tournamentMap.get(id))
    .filter(Boolean);

  if (resultTournamentSelect) {
    resultTournamentSelect.innerHTML = '<option value="">Select tournament</option>';

    orderedTournaments.forEach(tournament => {
      const option = document.createElement("option");
      option.value = tournament.id;
      option.textContent = tournament.title;
      resultTournamentSelect.appendChild(option);
    });
  }

  if (orderedTournaments.length === 1) {
    resultTournamentSelect.value = orderedTournaments[0].id;
    loadMatchesForTournament(orderedTournaments[0].id);
  } else if (matchResultInfo) {
    matchResultInfo.textContent = "Select a tournament to see its scheduled matches.";
  }
}

/* =====================================================
   LOAD MATCHES FOR SELECTED TOURNAMENT
===================================================== */

function loadMatchesForTournament(tournamentId) {
  selectedMatch = null;

  if (resultsClockInterval) {
    clearInterval(resultsClockInterval);
    resultsClockInterval = null;
  }

  clearResultTable("Select a match to enter its results.");

  if (!resultMatchSelect) return;

  const matches = availableMatches
    .filter(match => match.tournament_id === tournamentId)
    .sort((a, b) => a.match_number - b.match_number);

  resultMatchSelect.innerHTML = '<option value="">Select match</option>';

  if (matches.length === 0) {
    resultMatchSelect.disabled = true;
    return;
  }

  matches.forEach(match => {
    const option = document.createElement("option");
    option.value = match.id;

    option.textContent =
      `Match ${match.match_number}: ${match.match_name || "Match"} ` +
      `(${match.map || "No map"}) — ${match.start_time}`;

    resultMatchSelect.appendChild(option);
  });

  resultMatchSelect.disabled = false;

  if (matches.length === 1) {
    resultMatchSelect.value = matches[0].id;
    loadMatchResults(matches[0].id);
  } else if (matchResultInfo) {
    matchResultInfo.textContent = "Select the match whose results you want to enter.";
  }
}

/* =====================================================
   LOAD RESULTS FOR ONE MATCH
===================================================== */

async function loadMatchResults(matchId) {
  resultRequestVersion++;
  const requestVersion = resultRequestVersion;

  selectedMatch = availableMatches.find(match => match.id === matchId) || null;

  clearResultTable("Loading registered teams...");

  if (!selectedMatch) {
    clearResultTable("Match not found.");
    return;
  }

  startResultClock();

  const tournamentId = selectedMatch.tournament_id;

  const { data: participants, error: participantsError } = await supabase
    .from("participants")
    .select("user_id, slot_number")
    .eq("tournament_id", tournamentId)
    .order("slot_number", { ascending: true });

  if (requestVersion !== resultRequestVersion) return;

  if (participantsError) {
    console.error(participantsError);
    clearResultTable("Could not load registered teams.");
    showError("Could not load participants: " + participantsError.message);
    return;
  }

  if (!participants || participants.length === 0) {
    clearResultTable("No registered teams found for this tournament.");
    return;
  }

  const userIds = participants.map(p => p.user_id);

  const { data: profiles, error: profilesError } = await supabase
    .from("profiles")
    .select("id, team_name, in_game_name")
    .in("id", userIds);

  if (requestVersion !== resultRequestVersion) return;

  if (profilesError) {
    console.error(profilesError);
    clearResultTable("Could not load team profiles.");
    showError("Could not load profiles: " + profilesError.message);
    return;
  }

  const { data: savedResults, error: resultsError } = await supabase
    .from("match_results")
    .select(`
      user_id,
      slot_number,
      team_name,
      in_game_name,
      kills,
      placement,
      total_points
    `)
    .eq("match_id", matchId);

  if (requestVersion !== resultRequestVersion) return;

  if (resultsError) {
    console.error(resultsError);
    clearResultTable("Could not load existing match results.");
    showError("Could not load results: " + resultsError.message);
    return;
  }

  const profileMap = new Map((profiles || []).map(profile => [profile.id, profile]));
  const resultMap = new Map((savedResults || []).map(result => [result.user_id, result]));

  currentResultRows = participants.map(participant => {
    const profile = profileMap.get(participant.user_id) || {};
    const saved = resultMap.get(participant.user_id) || {};

    return {
      user_id: participant.user_id,
      slot_number: participant.slot_number,
      team_name: saved.team_name || profile.team_name || "Unknown Team",
      in_game_name: saved.in_game_name || profile.in_game_name || "—",
      kills: Number(saved.kills) || 0,
      placement: Number(saved.placement) || 0
    };
  });

  renderResultRows();
  updateResultLockState();

  if (resultEmptyMessage) resultEmptyMessage.hidden = true;
}

/* =====================================================
   RENDER RESULT ROWS
===================================================== */

function renderResultRows() {
  if (!resultTableBody) return;

  resultTableBody.innerHTML = "";

  if (currentResultRows.length === 0) {
    clearResultTable("No registered teams found.");
    return;
  }

  currentResultRows.forEach((player, index) => {
    const row = document.createElement("tr");

    row.dataset.userId = player.user_id;
    row.dataset.index = index;
    row.dataset.dirty = "false";

    row.innerHTML = `
      <td>${escapeHTML(player.slot_number)}</td>
      <td>${escapeHTML(player.team_name)}</td>
      <td>${escapeHTML(player.in_game_name)}</td>

      <td>
        <input
          type="number"
          class="kills"
          min="0"
          step="1"
          value="${player.kills}"
          aria-label="Kills for ${escapeHTML(player.team_name)}"
        />
      </td>

      <td>
        <input
          type="number"
          class="placement"
          min="0"
          max="16"
          step="1"
          value="${player.placement}"
          aria-label="Placement for ${escapeHTML(player.team_name)}"
        />
      </td>

      <td class="total">${calculateTotalPoints(player.kills, player.placement)}</td>
    `;

    resultTableBody.appendChild(row);

    const killsInput = row.querySelector(".kills");
    const placementInput = row.querySelector(".placement");

    function updateRowTotal() {
      const kills = Math.max(0, parseInt(killsInput.value, 10) || 0);
      const placement = Math.max(0, parseInt(placementInput.value, 10) || 0);

      row.querySelector(".total").textContent =
        calculateTotalPoints(kills, placement);
    }

    function markRowDirty() {
      row.dataset.dirty = "true";
      updateRowTotal();
      updateSaveButtonState();
    }

    killsInput.addEventListener("input", markRowDirty);
    placementInput.addEventListener("input", markRowDirty);
  });

  if (resultEmptyMessage) resultEmptyMessage.hidden = true;

  updateResultLockState();
}

/* =====================================================
   RESULT DATE / TOURNAMENT / MATCH CHANGES
===================================================== */

resultDateInput?.addEventListener("change", e => {
  loadResultTournamentsByDate(e.target.value);
});

resultTournamentSelect?.addEventListener("change", e => {
  loadMatchesForTournament(e.target.value);
});

resultMatchSelect?.addEventListener("change", e => {
  if (e.target.value) {
    loadMatchResults(e.target.value);
  } else {
    resultRequestVersion++;
    selectedMatch = null;

    if (resultsClockInterval) {
      clearInterval(resultsClockInterval);
      resultsClockInterval = null;
    }

    clearResultTable("Select a match.");

    if (matchResultInfo) {
      matchResultInfo.textContent = "Select a match to enter results.";
    }

    if (resultLockMessage) resultLockMessage.hidden = false;
  }
});

/* =====================================================
   SAVE RESULTS FOR SELECTED MATCH
===================================================== */

saveResultsButton?.addEventListener("click", async () => {
  if (!selectedMatch) {
    showError("Please select a match.");
    return;
  }

  updateResultLockState();

  if (!resultsUnlocked) {
    showError("Results entry is locked until the match start time.");
    return;
  }

  const dirtyRows = getDirtyResultRows();

  if (dirtyRows.length === 0) {
    showError("No changed results to save.");
    return;
  }

  const matchId = selectedMatch.id;
  const tournamentId = selectedMatch.tournament_id;
  const resultPayload = [];

  for (const row of dirtyRows) {
    const userId = row.dataset.userId;
    const index = Number(row.dataset.index);
    const player = currentResultRows[index];

    if (!player) {
      showError("Could not identify a team in the result table.");
      return;
    }

    const kills = Number(row.querySelector(".kills").value);
    const placement = Number(row.querySelector(".placement").value);

    if (
      !Number.isInteger(kills) ||
      kills < 0 ||
      !Number.isInteger(placement) ||
      placement < 0 ||
      placement > 16
    ) {
      showError(`Invalid kills or placement for ${player.team_name}.`);
      return;
    }

    resultPayload.push({
      match_id: matchId,
      tournament_id: tournamentId,
      user_id: userId,
      slot_number: player.slot_number,
      team_name: player.team_name,
      in_game_name: player.in_game_name,
      kills,
      placement,
      total_points: calculateTotalPoints(kills, placement)
    });
  }

  const originalButtonText = saveResultsButton.textContent;
  saveResultsButton.disabled = true;
  saveResultsButton.textContent = "Saving...";

  try {
    const { error } = await supabase
      .from("match_results")
      .upsert(resultPayload, {
        onConflict: "match_id,user_id"
      });

    if (error) throw error;

    alert(`${resultPayload.length} team result(s) saved successfully!`);
    await loadMatchResults(matchId);

  } catch (error) {
    console.error("Saving match results failed:", error);
    showError("Error saving results: " + error.message);

  } finally {
    saveResultsButton.textContent = originalButtonText;
    updateResultLockState();
  }
});

/* =====================================================
   LOGOUT
===================================================== */

document.getElementById("logoutBtn")?.addEventListener("click", async () => {
  await supabase.auth.signOut();
  window.location.href = "/";
});

/* =====================================================
   SEASON SECTION
===================================================== */

async function loadSeasonData() {
  const { error: updateError } = await supabase.rpc("update_season_status");

  if (updateError) {
    console.error("Season status update error:", updateError);
  }

  const { data: current, error: currentError } = await supabase
    .from("seasons")
    .select("*")
    .eq("status", "current")
    .maybeSingle();

  if (currentError) console.error(currentError);

  const currentSeasonElement = document.getElementById("currentSeason");

  if (currentSeasonElement) {
    currentSeasonElement.textContent = current
      ? `${current.name} (${current.season_code})\n${current.start_date} → ${current.end_date}`
      : "No active season";
  }

  const { data: upcoming, error } = await supabase
    .from("seasons")
    .select("*")
    .eq("status", "upcoming")
    .order("start_date", { ascending: true });

  if (error) {
    console.error(error);
    return;
  }

  const select = document.getElementById("upcomingSeasonSelect");
  if (!select) return;

  select.innerHTML = "";

  if (!upcoming || upcoming.length === 0) {
    select.innerHTML = '<option value="">No upcoming seasons</option>';
    return;
  }

  upcoming.forEach(season => {
    const option = document.createElement("option");
    option.value = season.id;
    option.textContent = season.name;
    select.appendChild(option);
  });
}

/* =====================================================
   CREATE SEASON
===================================================== */

document.getElementById("createSeasonBtn")?.addEventListener("click", async () => {
  const name = document.getElementById("seasonName").value.trim();
  const code = document.getElementById("seasonCode").value.trim();
  const start = document.getElementById("seasonStart").value;
  const end = document.getElementById("seasonEnd").value;

  if (!name || !code || !start || !end) {
    showError("Fill all fields.");
    return;
  }

  if (end < start) {
    showError("End date cannot be before start date.");
    return;
  }

  const { error } = await supabase
    .from("seasons")
    .insert([{
      name,
      season_code: code,
      start_date: start,
      end_date: end,
      status: "upcoming"
    }]);

  if (error) {
    showError(error.message);
    return;
  }

  alert("Season created!");
  loadSeasonData();
});

/* =====================================================
   SET UPCOMING SEASON
===================================================== */

document.getElementById("setUpcomingBtn")?.addEventListener("click", async () => {
  const seasonId = document.getElementById("upcomingSeasonSelect").value;

  if (!seasonId) {
    showError("Select an upcoming season.");
    return;
  }

  const { error: resetError } = await supabase
    .from("seasons")
    .update({ status: "past" })
    .eq("status", "upcoming");

  if (resetError) {
    showError(resetError.message);
    return;
  }

  const { error } = await supabase
    .from("seasons")
    .update({ status: "upcoming" })
    .eq("id", seasonId);

  if (error) {
    showError(error.message);
    return;
  }

  alert("Upcoming season updated!");
  loadSeasonData();
});

/* =====================================================
   START ADMIN PANEL
===================================================== */

checkAdmin();


/* =====================================================
   USER MANAGEMENT - BAN SYSTEM
   Dynamically creates its own UI.
   Does not replace existing admin functionality.
===================================================== */

async function initializeUserManagement() {
  // Verify admin access before displaying User Management.
  const { data: authorized, error: authError } =
    await supabase.rpc("is_authorized_admin");

  if (authError || authorized !== true) {
    console.error("User Management access denied.");
    return;
  }

  // Prevent duplicate initialization.
  if (document.getElementById("userManagementNav")) return;

  const navButton = document.createElement("button");
  navButton.id = "userManagementNav";
  navButton.className = "nav-btn";
  navButton.textContent = "User Management";

  // Place the new navigation button beside the existing navigation.
  const navParent = navSeason?.parentElement ||
    navResults?.parentElement ||
    document.body;

  navParent.appendChild(navButton);

  // Add styling without changing admin.css.
  const style = document.createElement("style");
  style.textContent = `
    #userManagementPanel {
      position: fixed;
      inset: 0;
      z-index: 9999;
      background: rgba(0,0,0,.82);
      display: none;
      overflow-y: auto;
      padding: 20px;
    }

    #userManagementPanel .um-container {
      max-width: 950px;
      margin: 30px auto;
      padding: 24px;
      background: #2a2829;
      color: #fff;
      border-radius: 12px;
      border: 1px solid #444;
    }

    #userManagementPanel input,
    #userManagementPanel select,
    #userManagementPanel textarea {
      width: 100%;
      box-sizing: border-box;
      padding: 11px;
      margin: 7px 0 14px;
      background: #3a3738;
      color: white;
      border: 1px solid #555;
      border-radius: 6px;
    }

    #userManagementPanel textarea {
      min-height: 80px;
      resize: vertical;
    }

    #userManagementPanel button {
      padding: 10px 15px;
      border: none;
      border-radius: 6px;
      cursor: pointer;
      font-weight: 600;
      margin: 4px;
    }

    #userManagementPanel .um-primary {
      background: #DAFF02;
      color: #201E1F;
    }

    #userManagementPanel .um-secondary {
      background: #444;
      color: white;
    }

    #userManagementPanel .um-danger {
      background: #FE572A;
      color: white;
    }

    #userManagementPanel .um-user,
    #userManagementPanel .um-ban {
      background: #322f30;
      border: 1px solid #494647;
      border-radius: 8px;
      padding: 14px;
      margin: 10px 0;
    }

    #userManagementPanel .um-user {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      flex-wrap: wrap;
    }

    #userManagementPanel .um-muted {
      color: #aaa;
      font-size: 13px;
      overflow-wrap: anywhere;
    }

    #userManagementPanel .um-status {
      color: #DAFF02;
      font-weight: 700;
    }

    #userManagementPanel .um-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
    }

    #userManagementPanel .um-hidden {
      display: none;
    }

    #userManagementPanel h2,
    #userManagementPanel h3 {
      margin-top: 20px;
    }

    @media(max-width:600px) {
      #userManagementPanel {
        padding: 8px;
      }

      #userManagementPanel .um-container {
        margin: 8px auto;
        padding: 15px;
      }

      #userManagementPanel .um-grid {
        grid-template-columns: 1fr;
      }
    }
  `;
  document.head.appendChild(style);

  const panel = document.createElement("div");
  panel.id = "userManagementPanel";

  panel.innerHTML = `
    <div class="um-container">

      <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;">
        <h2 style="margin:0;">User Management</h2>
        <button type="button" class="um-secondary" id="umClose">
          Close
        </button>
      </div>

      <hr style="border-color:#494647;margin:20px 0;">

      <h3>Search Users</h3>

      <input
        type="search"
        id="umSearch"
        placeholder="Search username, email, team name or IGN"
      >

      <button type="button" class="um-primary" id="umSearchBtn">
        Search
      </button>

      <div id="umSearchMessage" class="um-muted"></div>
      <div id="umSearchResults"></div>

      <div id="umSelectedUser" class="um-hidden">

        <hr style="border-color:#494647;margin:20px 0;">

        <h3>Selected User</h3>
        <div id="umUserDetails" class="um-user"></div>

        <h3>Ban User</h3>

        <label for="umReason">Reason for ban</label>
        <textarea
          id="umReason"
          maxlength="1000"
          placeholder="Explain why this user is being banned..."
        ></textarea>

        <label for="umDuration">Ban Duration</label>
        <select id="umDuration">
          <option value="1">1 Day</option>
          <option value="7">7 Days</option>
          <option value="30">30 Days</option>
          <option value="custom">Custom Expiry</option>
          <option value="permanent">Permanent Ban</option>
        </select>

        <div id="umCustomExpiry" class="um-hidden">
          <label for="umExpiryDate">Custom Expiry Date and Time</label>
          <input type="datetime-local" id="umExpiryDate">
        </div>

        <button type="button" class="um-danger" id="umBanBtn">
          Ban User
        </button>

        <div id="umBanMessage" class="um-muted"></div>

        <hr style="border-color:#494647;margin:20px 0;">

        <h3>Ban History</h3>
        <div id="umBanHistory">Loading...</div>

      </div>
    </div>
  `;

  document.body.appendChild(panel);

  let selectedUser = null;

  const searchInput = panel.querySelector("#umSearch");
  const searchResults = panel.querySelector("#umSearchResults");
  const searchMessage = panel.querySelector("#umSearchMessage");
  const selectedSection = panel.querySelector("#umSelectedUser");
  const banHistory = panel.querySelector("#umBanHistory");
  const banMessage = panel.querySelector("#umBanMessage");
  const durationSelect = panel.querySelector("#umDuration");
  const customExpiry = panel.querySelector("#umCustomExpiry");

  function setMessage(element, message, isError = false) {
    element.textContent = message;
    element.style.color = isError ? "#ff7777" : "#DAFF02";
  }

  function formatDate(value) {
    if (!value) return "Permanent";

    return new Date(value).toLocaleString();
  }

  function getBanStatus(ban) {
    if (ban.lifted_at) return "UNBANNED";

    if (ban.expires_at && new Date(ban.expires_at) <= new Date()) {
      return "EXPIRED";
    }

    return "ACTIVE";
  }

  function displaySelectedUser() {
    if (!selectedUser) return;

    selectedSection.classList.remove("um-hidden");

    panel.querySelector("#umUserDetails").innerHTML = `
      <div>
        <strong>${escapeHTML(selectedUser.full_name || "Unnamed User")}</strong>
        <div class="um-muted">${escapeHTML(selectedUser.email || "No email")}</div>
        <div class="um-muted">Team: ${escapeHTML(selectedUser.team_name || "—")}</div>
        <div class="um-muted">IGN: ${escapeHTML(selectedUser.in_game_name || "—")}</div>
        <div class="um-muted">User ID: ${escapeHTML(selectedUser.id)}</div>
      </div>
    `;

    loadUserBanHistory();
  }

  async function searchUsers() {
    const term = searchInput.value.trim();

    searchResults.innerHTML = "";
    setMessage(searchMessage, "");

    if (term.length < 2) {
      setMessage(searchMessage, "Enter at least 2 characters.", true);
      return;
    }

    // Prevent Supabase filter syntax from being injected into the search.
    const safeTerm = term.replace(/[(),]/g, " ").trim();

    if (!safeTerm) {
      setMessage(searchMessage, "Invalid search term.", true);
      return;
    }

    setMessage(searchMessage, "Searching...");

    const { data, error } = await supabase
      .from("profiles")
      .select("id, email, full_name, team_name, in_game_name")
      .or(
        `full_name.ilike.%${safeTerm}%,email.ilike.%${safeTerm}%,team_name.ilike.%${safeTerm}%,in_game_name.ilike.%${safeTerm}%`
      )
      .limit(20);

    if (error) {
      console.error("User search error:", error);
      setMessage(searchMessage, error.message, true);
      return;
    }

    if (!data || data.length === 0) {
      setMessage(searchMessage, "No users found.");
      return;
    }

    setMessage(searchMessage, `${data.length} user(s) found.`);

    data.forEach(user => {
      const card = document.createElement("div");
      card.className = "um-user";

      const details = document.createElement("div");
      details.innerHTML = `
        <strong>${escapeHTML(user.full_name || "Unnamed User")}</strong>
        <div class="um-muted">${escapeHTML(user.email || "No email")}</div>
        <div class="um-muted">
          Team: ${escapeHTML(user.team_name || "—")}
          · IGN: ${escapeHTML(user.in_game_name || "—")}
        </div>
      `;

      const selectButton = document.createElement("button");
      selectButton.className = "um-primary";
      selectButton.textContent = "Select User";

      selectButton.addEventListener("click", () => {
        selectedUser = user;
        displaySelectedUser();
        banMessage.textContent = "";
      });

      card.append(details, selectButton);
      searchResults.appendChild(card);
    });
  }

  async function loadUserBanHistory() {
    if (!selectedUser) return;

    banHistory.textContent = "Loading ban history...";

    const { data: bans, error } = await supabase
      .from("user_bans")
      .select("id, reason, created_at, expires_at, lifted_at, lifted_by")
      .eq("user_id", selectedUser.id)
      .order("created_at", { ascending: false });

    if (error) {
      console.error("Ban history error:", error);
      banHistory.textContent = "Could not load ban history: " + error.message;
      return;
    }

    if (!bans || bans.length === 0) {
      banHistory.textContent = "No ban history for this user.";
      return;
    }

    banHistory.innerHTML = "";

    bans.forEach(ban => {
      const status = getBanStatus(ban);
      const card = document.createElement("div");
      card.className = "um-ban";

      card.innerHTML = `
        <div class="um-status">${status}</div>
        <p><strong>Reason:</strong> ${escapeHTML(ban.reason)}</p>
        <p class="um-muted">Created: ${escapeHTML(formatDate(ban.created_at))}</p>
        <p class="um-muted">Expires: ${escapeHTML(formatDate(ban.expires_at))}</p>
        ${
          ban.lifted_at
            ? `<p class="um-muted">Unbanned: ${escapeHTML(formatDate(ban.lifted_at))}</p>`
            : ""
        }
        ${
          status === "ACTIVE"
            ? `<button type="button" class="um-danger um-unban" data-ban-id="${escapeHTML(ban.id)}">Unban User</button>`
            : ""
        }
      `;

      banHistory.appendChild(card);
    });
  }

  async function banSelectedUser() {
    if (!selectedUser) {
      setMessage(banMessage, "Select a user first.", true);
      return;
    }

    const reason = panel.querySelector("#umReason").value.trim();
    const duration = durationSelect.value;

    if (!reason) {
      setMessage(banMessage, "A ban reason is required.", true);
      return;
    }

    let expiresAt = null;

    if (duration === "custom") {
      const value = panel.querySelector("#umExpiryDate").value;

      if (!value) {
        setMessage(banMessage, "Select a custom expiry date.", true);
        return;
      }

      const expiryDate = new Date(value);

      if (Number.isNaN(expiryDate.getTime()) || expiryDate <= new Date()) {
        setMessage(banMessage, "Expiry must be in the future.", true);
        return;
      }

      expiresAt = expiryDate.toISOString();

    } else if (duration !== "permanent") {
      const days = Number(duration);
      expiresAt = new Date(
        Date.now() + days * 24 * 60 * 60 * 1000
      ).toISOString();
    }

    const button = panel.querySelector("#umBanBtn");
    button.disabled = true;
    button.textContent = "Processing...";

    try {
      const { data, error } = await supabase.rpc("admin_ban_user", {
        p_user_id: selectedUser.id,
        p_reason: reason,
        p_expires_at: expiresAt
      });

      if (error) throw error;

      if (typeof data === "string" &&
          /access denied|error|already banned|cannot ban/i.test(data)) {
        throw new Error(data);
      }

      setMessage(banMessage, data || "Ban request completed.");
      panel.querySelector("#umReason").value = "";
      await loadUserBanHistory();

    } catch (error) {
      console.error("Ban error:", error);
      setMessage(banMessage, error.message, true);

    } finally {
      button.disabled = false;
      button.textContent = "Ban User";
    }
  }

  async function unbanUser(banId, button) {
    if (!confirm("Are you sure you want to unban this user?")) return;

    button.disabled = true;
    button.textContent = "Processing...";

    try {
      const { data, error } = await supabase.rpc("admin_unban_user", {
        p_ban_id: banId
      });

      if (error) throw error;

      if (typeof data === "string" &&
          /access denied|error|not found|already/i.test(data)) {
        throw new Error(data);
      }

      setMessage(banMessage, data || "Unban request completed.");
      await loadUserBanHistory();

    } catch (error) {
      console.error("Unban error:", error);
      setMessage(banMessage, error.message, true);

    } finally {
      button.disabled = false;
      button.textContent = "Unban User";
    }
  }

  // Navigation.
  navButton.addEventListener("click", () => {
    panel.style.display = "block";
    navButton.classList.add("active");
  });

  function closePanel() {
    panel.style.display = "none";
    navButton.classList.remove("active");
  }

  panel.querySelector("#umClose").addEventListener("click", closePanel);

  panel.addEventListener("click", e => {
    if (e.target === panel) closePanel();
  });

  // Search.
  panel.querySelector("#umSearchBtn").addEventListener("click", searchUsers);

  searchInput.addEventListener("keydown", e => {
    if (e.key === "Enter") searchUsers();
  });

  // Ban duration.
  durationSelect.addEventListener("change", () => {
    customExpiry.classList.toggle(
      "um-hidden",
      durationSelect.value !== "custom"
    );
  });

  // Ban.
  panel.querySelector("#umBanBtn").addEventListener("click", banSelectedUser);

  // Unban.
  banHistory.addEventListener("click", e => {
    const button = e.target.closest(".um-unban");
    if (!button) return;

    unbanUser(button.dataset.banId, button);
  });
}

// Initialize the ban interface.
initializeUserManagement();
