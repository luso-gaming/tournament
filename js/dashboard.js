import { supabase } from "./supabase.js";

/* AUTH CHECK */

const { data: { session } } = await supabase.auth.getSession();

if (!session) {
  window.location.href = "/login.html";
}

const userId = session.user.id;

document.getElementById("userEmail").textContent = session.user.email;
document.getElementById("userName").textContent =
  session.user.user_metadata?.full_name || "Not provided";

/* LOAD PROFILE DATA */

let lastUpdateDate = null;

async function loadProfile() {
  const { data, error } = await supabase
    .from("profiles")
    .select(`
      team_name,
      in_game_name,
      points,
      rank,
      rank_points,
      last_name_update
    `)
    .eq("id", userId)
    .single();

  if (error) {
    console.error(error);
    alert("Failed to load profile");
    return;
  }

  if (!data) return;

  // ✅ SET DATA
  document.getElementById("dashboardAvatar").src =
  session.user.user_metadata?.avatar_url ||
  `https://ui-avatars.com/api/?name=${session.user.email}`;

  
  document.getElementById("userName").textContent =
    session.user.user_metadata?.full_name || "Not provided";

  document.getElementById("userEmail").textContent =
    session.user.email;

  document.getElementById("userTeam").textContent =
    data.team_name || "Not set";

  document.getElementById("userIgn").textContent =
    data.in_game_name || "Not set";

  document.getElementById("userPoints").innerText =
    data.points || 0;

    const rank = data.rank || "Untrained 5";
    const rankPoints = data.rank_points || 0;
    const rankParts = rank.split(" ");
    const rankNumber = rankParts.pop() || "1";
    const rankName = rankParts.join(" ");
    
    // 🏆 Set rank text
    const rankEl = document.getElementById("userRank");
    if (rankEl) {
      rankEl.innerText = rank;
    }
    
    // 📊 Progress bar (each sub-rank = 100 points)
    const progress = rankPoints % 100;
    const percent = (progress / 100) * 100;
    
    const progressBar = document.getElementById("rankProgressBar");
    if (progressBar) {
      progressBar.style.width = percent + "%";
      progressBar.style.transition = "width 0.5s ease";
    }
    
    const pointsText = document.getElementById("rankPointsText");
    if (pointsText) {
      pointsText.innerText = `${progress} / 100 RP`;
    }
    
  
    

const color = getRankColor(rank);
const textColor = getTextColor(color);

const stars = document.querySelectorAll(".rankStar");
const circles = document.querySelectorAll(".rankCircle");
const numbers = document.querySelectorAll(".rankNumber");

if (rankEl) {
  rankEl.style.background = color;
}


if (stars.length) {
  stars.forEach(el => el.setAttribute("fill", color));
}

if (circles.length) {
  circles.forEach(el => el.setAttribute("fill", color));
}

if (numbers.length) {
  numbers.forEach(el => {
    el.textContent = rankNumber;
    el.setAttribute("fill", textColor);
  });
}

  // ✅ REMOVE SKELETON
  removeSkeleton("userName");
  removeSkeleton("userEmail");
  removeSkeleton("userTeam");
  removeSkeleton("userIgn");

  lastUpdateDate = data.last_name_update;
}

function getRankColor(rank) {
      if (rank.includes("Bronze")) return "#cd7f32";
      if (rank.includes("Silver")) return "#c0c0c0";
      if (rank.includes("Gold")) return "#ffd700";
      if (rank.includes("Platinum")) return "#00e5ff";
      if (rank.includes("Diamond")) return "#3b82f6";
      if (rank.includes("Master")) return "#a855f7";
      if (rank.includes("Legend")) return "#ff0000";
      return "#64748b";
    }

    
function getTextColor(bg) {
  const darkColors = ["#3b82f6", "#a855f7", "#ff0000", "#64748b"];
  return darkColors.includes(bg) ? "#fff" : "#000";
}

/* LOAD STATS DATA */
async function loadStats() {

  const { data, error } = await supabase
    .from("match_results")
    .select("kills")
    .eq("user_id", userId); // 🔐 secure

  console.log("Match Data:", data);

  if (error) {
    console.error(error);
    return;
  }

  if (!data || data.length === 0) {
    document.getElementById("userKills").innerText = 0;
    document.getElementById("userMatches").innerText = 0;
    document.getElementById("userKD").innerText = "0.00";
    return;
  }

  let totalKills = 0;
  let matches = data.length;

  data.forEach(row => {
    totalKills += row.kills || 0;
  });

  const kd = (totalKills / matches).toFixed(2);

  document.getElementById("userKills").innerText = totalKills;
  document.getElementById("userMatches").innerText = matches;
  document.getElementById("userKD").innerText = kd;
}
await loadProfile();
await loadStats();

/* EDIT / SAVE LOGIC */

const editBtn = document.getElementById("editProfileBtn");
const teamSpan = document.getElementById("userTeam");
const ignSpan = document.getElementById("userIgn");
const teamInput = document.getElementById("teamInput");
const ignInput = document.getElementById("ignInput");

let editMode = false;

function validateInput(team, ign) {

  if (!team || !ign) return "All fields required";

  if (team.length < 3 || team.length > 20)
    return "Team name must be 3–20 characters";

  if (ign.length < 3 || ign.length > 20)
    return "IGN must be 3–20 characters";

  const regex = /^[a-zA-Z0-9 ]+$/;

  if (!regex.test(team)) return "Invalid team name";
  if (!regex.test(ign)) return "Invalid IGN";

  return null;
}


editBtn.addEventListener("click", async () => {

  if (!editMode) {

    // ⛔ 14 DAY RULE
    if (lastUpdateDate) {
      const last = new Date(lastUpdateDate);
      const now = new Date();
      const diffDays = (now - last) / (1000 * 60 * 60 * 24);

      if (diffDays < 14) {
        alert("You can update team name only once every 14 days.");
        return;
      }
    }

    // 👉 ENTER EDIT MODE
    editMode = true;
    editBtn.textContent = "Save";

    teamInput.value = teamSpan.textContent;
    ignInput.value = ignSpan.textContent;

    teamSpan.classList.add("hidden");
    ignSpan.classList.add("hidden");

    teamInput.classList.remove("hidden");
    ignInput.classList.remove("hidden");

  
  } else {
  
    const newTeam = teamInput.value.trim();
    const newIgn = ignInput.value.trim();
  
    const validationError = validateInput(newTeam, newIgn);
  
    if (validationError) {
      alert(validationError);
      return;
    }
  
    // Check unique team name
    const { data: existingTeam, error: checkError } = await supabase
      .from("profiles")
      .select("id")
      .eq("team_name", newTeam)
      .neq("id", userId)
      .maybeSingle();
  
    if (checkError) {
      console.error(checkError);
      alert("Unable to verify team name. Please try again.");
      return;
    }
  
    if (existingTeam) {
      alert("Team name already taken");
      return;
    }
  
    // Update profile
    editBtn.disabled = true;
    editBtn.textContent = "Saving...";
  
    const { error } = await supabase
      .from("profiles")
      .update({
        team_name: newTeam,
        in_game_name: newIgn
      })
      .eq("id", userId);
  
    editBtn.disabled = false;
  
    if (error) {
      console.error("Profile update error:", error);
  
      if (error.message.includes("14 days")) {
        alert(error.message);
      } else {
        alert("Error updating profile: " + error.message);
      }
  
      return;
    }
  
    alert("Profile updated successfully");
  
    // Exit edit mode
    editMode = false;
    editBtn.textContent = "Edit Profile";
  
    teamSpan.classList.remove("hidden");
    ignSpan.classList.remove("hidden");
  
    teamInput.classList.add("hidden");
    ignInput.classList.add("hidden");
  
    await loadProfile();
  }
  
});


function removeSkeleton(id) {
  document.getElementById(id).classList.remove("skeleton-text");
}


/* BACK BUTTON */

document.getElementById("backBtn")
  ?.addEventListener("click", () => {
    window.history.back();
  });

/* LOGOUT */

document
  .getElementById("logoutBtn")
  .addEventListener("click", async () => {
    await supabase.auth.signOut();
    window.location.href = "/index.html";
  });

  // 🔘 TAB SWITCH
document.querySelectorAll(".tab-btn").forEach(btn => {
  btn.addEventListener("click", () => {

    document.querySelectorAll(".tab-btn")
      .forEach(b => b.classList.remove("active"));

    document.querySelectorAll(".tab-content")
      .forEach(c => c.classList.remove("active"));

    btn.classList.add("active");

    document.getElementById(btn.dataset.tab + "Tab")
      .classList.add("active");
  });
});