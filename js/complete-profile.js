
import { supabase } from "./supabase.js";

/* ================= CONFIGURATION ================= */

const saveBtn = document.getElementById("saveBtn");
const messageBox = document.getElementById("formMessage");

let userId = null;

/* ================= MESSAGE HANDLING ================= */

function showMessage(message, type = "error") {
  messageBox.textContent = "";

  const p = document.createElement("p");
  p.textContent = message;

  messageBox.appendChild(p);

  messageBox.classList.remove(
    "success-message",
    "error-message"
  );

  messageBox.classList.add(
    type === "success"
      ? "success-message"
      : "error-message"
  );
}

function resetButton() {
  saveBtn.classList.remove(
    "success",
    "loading",
    "error",
    "retry"
  );

  saveBtn.disabled = false;
}

function getErrorMessage(error) {
  console.error("Complete Profile Error:", {
    message: error?.message,
    code: error?.code,
    details: error?.details,
    hint: error?.hint,
    error
  });

  if (!error) {
    return "An unknown error occurred. Please try again.";
  }

  switch (error.code) {
    case "42501":
      return "Permission denied. Your profile could not be updated. Please contact support.";

    case "23505":
      return "This team name is already registered. Please choose another.";

    case "23502":
      return "A required profile field is missing. Please check your information.";

    case "23503":
      return "A required database record could not be found.";

    case "22P02":
      return "Invalid information was submitted. Please check your entries.";

    case "PGRST116":
      return "Required profile or legal information could not be found.";

    case "PGRST204":
      return "A profile field is not recognized by the database. Please contact support.";

    default:
      break;
  }

  const message = (error.message || "").toLowerCase();

  if (
    message.includes("network") ||
    message.includes("fetch")
  ) {
    return "Network error. Check your internet connection and try again.";
  }

  if (
    message.includes("jwt") ||
    message.includes("token") ||
    message.includes("unauthorized")
  ) {
    return "Your login session has expired. Please log in again.";
  }

  return (
    "Unable to save your profile. " +
    (error.message || "Unknown database error")
  );
}

/* ================= AUTHENTICATION ================= */

async function initializeProfilePage() {
  try {
    const {
      data: { session },
      error
    } = await supabase.auth.getSession();

    if (error) throw error;

    if (!session) {
      window.location.href = "/login.html";
      return;
    }

    userId = session.user.id;

    console.log("Complete Profile initialized.", {
      userId
    });

  } catch (error) {
    console.error("Profile initialization failed:", error);

    showMessage(
      "Unable to verify your login session. Please log in again."
    );

    saveBtn.disabled = true;
  }
}

/* ================= LOAD LEGAL DOCUMENTS ================= */

async function getLegalVersions() {
  const { data, error } = await supabase
    .from("legal_documents")
    .select("document_type, current_version")
    .in("document_type", ["terms", "privacy"]);

  if (error) {
    console.error("Legal documents query failed:", error);
    throw error;
  }

  if (!data || data.length === 0) {
    throw new Error("Legal document records were not found.");
  }

  const terms = data.find(
    document => document.document_type === "terms"
  );

  const privacy = data.find(
    document => document.document_type === "privacy"
  );

  if (!terms || !privacy) {
    throw new Error(
      "Terms or Privacy Policy version is missing."
    );
  }

  if (!terms.current_version || !privacy.current_version) {
    throw new Error(
      "Current legal document version is missing."
    );
  }

  return {
    termsVersion: terms.current_version,
    privacyVersion: privacy.current_version
  };
}

/* ================= CHECK TEAM NAME ================= */

async function checkTeamName(teamName) {
  const { data, error } = await supabase
    .from("profiles")
    .select("id")
    .eq("team_name", teamName)
    .neq("id", userId)
    .limit(1)
    .maybeSingle();

  if (error) {
    console.error("Team name check failed:", error);
    throw error;
  }

  return Boolean(data);
}

/* ================= SAVE PROFILE ================= */

async function saveProfile() {
  const teamName = document
    .getElementById("teamName")
    .value.trim();

  const ign = document
    .getElementById("ign")
    .value.trim();

  const ageConfirm = document
    .getElementById("ageConfirm")
    .checked;

  const termsPrivacy = document
    .getElementById("termsPrivacy")
    .checked;

  // Required fields

  if (!teamName || !ign) {
    throw {
      message: "Please enter both your Team Name and In Game Name.",
      validation: true
    };
  }

  if (teamName.length > 50 || ign.length > 50) {
    throw {
      message: "Team Name and In Game Name must not exceed 50 characters.",
      validation: true
    };
  }

  // Age confirmation is optional for profile completion.
  // Pro and Legend tournament eligibility must enforce it separately.

  if (!termsPrivacy) {
    throw {
      message: "Please agree to the Terms & Conditions and Privacy Policy.",
      validation: true
    };
  }

  // Get current legal document versions

  const {
    termsVersion,
    privacyVersion
  } = await getLegalVersions();

  // Check duplicate team name

  const teamAlreadyExists = await checkTeamName(teamName);

  if (teamAlreadyExists) {
    throw {
      message: "This team name is already taken. Please choose another.",
      validation: true
    };
  }

  // Consent timestamp

  const consentTime = new Date().toISOString();

  // Prepare update

  const updateData = {
    team_name: teamName,
    in_game_name: ign,

    terms_version_accepted: termsVersion,
    terms_consented_at: consentTime,

    privacy_version_accepted: privacyVersion,
    privacy_consented_at: consentTime
  };

  // Save age consent only when checked

  if (ageConfirm) {
    updateData.age_confirmed = true;
    updateData.age_consented_at = consentTime;
  }

  console.log("Starting profile update.", {
    userId,
    fields: Object.keys(updateData)
  });

  const { data, error } = await supabase
    .from("profiles")
    .update(updateData)
    .eq("id", userId)
    .select("id");

  if (error) {
    console.error("Supabase profile update failed:", error);
    throw error;
  }

  if (!data || data.length === 0) {
    throw new Error(
      "No profile record was updated. Check your profile permissions and user record."
    );
  }

  return true;
}

/* ================= BUTTON EVENT ================= */

saveBtn.addEventListener("click", async event => {
  event.preventDefault();

  if (!userId || saveBtn.disabled) return;

  resetButton();

  messageBox.textContent = "";

  messageBox.classList.remove(
    "success-message",
    "error-message"
  );

  saveBtn.classList.add("loading");
  saveBtn.disabled = true;

  try {
    await saveProfile();

    resetButton();
    saveBtn.classList.add("success");

    showMessage(
      "Profile completed successfully.",
      "success"
    );

    console.log("Profile completed successfully.");

    setTimeout(() => {
      window.location.href = "/index.html";
    }, 1500);

  } catch (error) {
    console.error("PROFILE SAVE FAILED:", error);

    resetButton();
    saveBtn.classList.add("error");

    const message = error.validation
      ? error.message
      : getErrorMessage(error);

    showMessage(message);

    saveBtn.classList.add("retry");
  }
});

/* ================= START ================= */

initializeProfilePage();
