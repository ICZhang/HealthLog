import { auth, db } from "./firebase-config.js";
import { 
  getAuth, 
  createUserWithEmailAndPassword, 
  signInWithEmailAndPassword, 
  sendPasswordResetEmail,
  onAuthStateChanged,
  signOut 
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import { 
  collection, 
  addDoc, 
  doc, 
  setDoc,
  getDoc, 
  onSnapshot, 
  query, 
  orderBy,
  deleteDoc 
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

//Key functions are showviewmodal, populateform, getformdata, resetform

// Global Variables
let currentUser = null;
let unsubscribeLogs = null;
let isSignUp = false;
let allPastRecords = [];
let painChartInstance = null;
let analyticsRenderId = 0; // newest analytics render; older ones still loading stop when it changes
window.activeAnalyticsTab = "pain";
let editingSoupIndex = null;

// Per-account display settings (stored in users/{uid}/logs/app_settings)
const TEXT_SIZE_SCALE = { small: 0.875, medium: 1, large: 1.2 };
const THEMES = ["light", "ocean", "green", "dark"];
const BUTTON_COLORS = ["theme", "blue", "teal", "green", "purple", "pink", "orange", "slate"];
// Parts of the log whose times can fill in by themselves
const AUTO_TIME_SECTIONS = ["bm", "water", "cromolyn", "morning-med", "evening-med", "bedtime-med", "herbal", "enteragram", "formula", "soup", "pain", "mood", "behavior"];
const DEFAULT_SETTINGS = { textSize: "medium", theme: "light", buttonColor: "theme", sectionOrder: [], autoTimeSections: [], fillTimesOnSave: false };
const SETTINGS_CACHE_KEY = "healthlog-display-settings";
let appSettings = { ...DEFAULT_SETTINGS };
const DEFAULT_SECTION_ORDER = getSectionOrder();

// Last-used display settings, so the page doesn't flash the default theme before sign-in finishes
try {
  applySettings(JSON.parse(localStorage.getItem(SETTINGS_CACHE_KEY)) || {});
} catch (err) {
  console.warn("Could not read cached display settings:", err);
}

const BM_TYPE_COLORS = {
    "No BM": "#000000", //Black
    2: "#8e44ad", // Gray 
    3: "#2980b9", // Purple
    4: "#27ae60", // Blue
    5: "#f1c40f", // Green
    6: "#e67e22", // Yellow
    7: "#e74c3c", // Orange
    1: "#7f8c8d"  // Red
};

// DOM Elements
const userEmailEl = document.getElementById("user-email");
const logForm = document.getElementById("log-form");
const editingDocIdInput = document.getElementById("editing-doc-id");
const cancelEditBtn = document.getElementById("cancel-edit-btn");
const saveLogBtn = document.getElementById("save-log-btn");

// Navigation Tabs
const tabNewBtn = document.getElementById("tab-new-btn");
const tabPastBtn = document.getElementById("tab-past-btn");
const sectionNewEntry = document.getElementById("section-new-entry");
const sectionPastRecords = document.getElementById("section-past-records");
const logList = document.getElementById("log-list");

// Analytics Elements
const openAnalyticsBtn = document.getElementById("open-analytics-btn");
const closeAnalyticsBtn = document.getElementById("close-analytics-btn");
const analyticsModal = document.getElementById("analytics-modal");
const openSettingsBtn = document.getElementById("open-settings-btn");
const settingsModal = document.getElementById("settings-modal");
const analyticsMonthInput = document.getElementById("analytics-month");

// Containers
const bmContainer = document.getElementById("bm-container");
const formulaContainer = document.getElementById("formula-container");
const activitiesContainer = document.getElementById("activities-container");
const waterContainer = document.getElementById("water-container");
const herbalContainer = document.getElementById("herbal-container");
const enteragramContainer = document.getElementById("enteragram-container");
const painContainer = document.getElementById("pain-container");
const moodContainer = document.getElementById("mood-container");
const behaviorContainer = document.getElementById("behavior-container");
const cromolynContainer = document.getElementById("cromolyn-container");

// Add Row Buttons
const addBmBtn = document.getElementById("add-bm-btn");
const addFormulaBtn = document.getElementById("add-formula-btn");
const addActivityBtn = document.getElementById("add-activity-btn");
const addWaterBtn = document.getElementById("add-water-btn");
const addHerbalBtn = document.getElementById("add-herbal-btn");
const addEnteragramBtn = document.getElementById("add-enteragram-btn");
const addPainBtn = document.getElementById("add-pain-btn");
const addMoodBtn = document.getElementById("add-mood-btn");
const addBehaviorBtn = document.getElementById("add-behavior-btn");
const addCromolynBtn = document.getElementById("add-cromolyn-btn");


let loggedSoups = [];

const saveSoupBtn = document.getElementById("save-soup-btn");
const soupNameInput = document.getElementById("soup-name-input");
const soupTimeInput = document.getElementById("soup-time-input");
const savedSoupsList = document.getElementById("saved-soups-list");

document.querySelectorAll("input").forEach(input => input.setAttribute("autocomplete", "off"));

// Makes typed text safe to place in HTML. Without this, a " or < in a name cuts the
// rest of it off when a log is opened for editing. Works on whole log entries too.
function escapeHtml(value) {
  if (typeof value === "string") {
    return value.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  if (Array.isArray(value)) return value.map(escapeHtml);
  if (value && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(Object.entries(value).map(([key, v]) => [key, escapeHtml(v)]));
  }
  return value;
}

// Delete Entry Handler
async function deleteLogRecord(docId) {
  const confirmed = confirm("Are you sure you want to delete this care record? This action cannot be undone.");
  if (!confirmed || !currentUser) return;

  try {
    await deleteDoc(doc(db, "users", currentUser.uid, "logs", docId));
    alert("Care record deleted successfully.");
  } catch (err) {
    console.error("Error deleting record:", err);
    alert("Failed to delete record. Please try again.");
  }
}

// Render filtered records to DOM
function renderRecordsList(records) {
  logList.innerHTML = "";

  if (records.length === 0) {
    logList.innerHTML = `<li style="color: var(--text-5); font-size: 0.9rem;">No matching care records found.</li>`;
    return;
  }

  records.forEach(({ docId, data }) => {
    const li = document.createElement("li");
    li.style.cssText = "background: var(--surface-2); border: 1px solid var(--border); border-radius: 6px; padding: 12px; margin-bottom: 10px; list-style: none;";
    
    li.innerHTML = `
     <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: nowrap; gap: 4px;">
      <strong>📅 ${data.date} at ${formatTo12Hour(data.time)}</strong>
        <div style="display: flex; gap: 4px; flex-shrink: 0;">
          <button type="button" class="view-log-btn" style="width: auto; padding: 3px 6px; font-size: 0.75rem; margin:0; background: #2ecc71;">View</button>
          <button type="button" class="edit-log-btn" style="width: auto; padding: 3px 6px; font-size: 0.75rem; margin:0; background: var(--button);">Edit</button>
          <button type="button" class="delete-log-btn" style="width: auto; padding: 3px 6px; font-size: 0.75rem; margin:0; background: #e74c3c;">Delete</button>
        </div>
      </div>
      <p style="margin: 6px 0; font-size: 0.9rem; color: var(--text-3);">
        <strong>BMs:</strong> ${data.bowelMovements ? data.bowelMovements.length : 0} logged | 
        <strong>Warm Water:</strong> ${Array.isArray(data.warmWater) ? data.warmWater.length : 0} entries
      </p>
      ${data.notes ? `<p style="margin: 4px 0; font-size: 0.85rem; color: var(--text-4); font-style: italic;">"${escapeHtml(data.notes.slice(0, 60))}..."</p>` : ''}
    `;

    li.querySelector(".view-log-btn").addEventListener("click", () => showViewModal(data));
    li.querySelector(".edit-log-btn").addEventListener("click", () => populateFormForEdit(docId, data));
    li.querySelector(".delete-log-btn").addEventListener("click", () => deleteLogRecord(docId));

    logList.appendChild(li);
  });
}

// Filter Logic Function
function applySearchAndFilter() {
  const filterDate = document.getElementById("filter-date-input")?.value || "";

  const filtered = allPastRecords.filter(({ data }) => {
    return !filterDate || data.date === filterDate;
  });

  renderRecordsList(filtered);
}

// Load Firestore Records into Cache & Add Listeners
function loadPastRecords(userId) {
  const q = query(collection(db, "users", userId, "logs"), orderBy("date", "desc"));
  
  unsubscribeLogs = onSnapshot(q, async (snapshot) => {
    let records = [];
    snapshot.forEach((docSnap) => {
      records.push({ docId: docSnap.id, data: docSnap.data() });
    });

    // Sort records chronologically (Newest first) by date AND time/timestamp
    records.sort((a, b) => {
      const dateA = a.data.date || "";
      const dateB = b.data.date || "";

      // 1. Primary sort: Date string comparison
      if (dateA !== dateB) {
        return dateB.localeCompare(dateA); // Descending (newest date first)
      }

      // 2. Secondary sort: Compare time string or createdAt timestamp
      const timeA = a.data.time || a.data.timeLogged || (a.data.createdAt?.toDate ? a.data.createdAt.toDate().toISOString() : "");
      const timeB = b.data.time || b.data.timeLogged || (b.data.createdAt?.toDate ? b.data.createdAt.toDate().toISOString() : "");

      return timeB.localeCompare(timeA); // Descending (newest time first)
    });

    allPastRecords = records;
    window.allRecords = allPastRecords;

    applySearchAndFilter();

    // Ensure goals are loaded and chart is rendered once data arrives
    if (typeof loadUserGoals === "function") {
      await loadUserGoals();
    }
    if (typeof renderAnalyticsChart === "function") {
      renderAnalyticsChart();
    }
  });
}

// Search and Filter Event Listeners
document.getElementById("filter-date-input")?.addEventListener("change", applySearchAndFilter);
document.getElementById("clear-filter-btn")?.addEventListener("click", () => {
    const dateInput = document.getElementById("filter-date-input");
    if (dateInput) dateInput.value = "";
    applySearchAndFilter();
});

// Toggle Handler
function handleAuthToggle() {
  isSignUp = !isSignUp;
  showAuthMessage("");
  document.getElementById("auth-title").textContent = isSignUp ? "Sign Up" : "Sign In";
  document.getElementById("auth-btn").textContent = isSignUp ? "Sign Up" : "Sign In";
  
  // Toggle Forgot Password visibility based on mode
  const forgotBtn = document.getElementById("forgot-password-link");
  if (forgotBtn) forgotBtn.style.display = isSignUp ? "none" : "inline";

  document.getElementById("toggle-wrapper").innerHTML = isSignUp 
    ? `Already have an account? <span class="toggle-link" id="toggle-auth" style="color: var(--link); cursor: pointer; text-decoration: underline;">Sign In</span>`
    : `Don't have an account? <span class="toggle-link" id="toggle-auth" style="color: var(--link); cursor: pointer; text-decoration: underline;">Sign Up</span>`;
}
  
document.getElementById("toggle-wrapper")?.addEventListener("click", (e) => {
    if (e.target && e.target.id === "toggle-auth") {
        handleAuthToggle();
    }
});

// Message under the sign-in form
function showAuthMessage(text, isError = true) {
  const el = document.getElementById("error-msg");
  el.textContent = text;
  el.classList.toggle("info", !isError);
}

// Forgot Password Listener
document.getElementById("forgot-password-link")?.addEventListener("click", async (e) => {
  const button = e.currentTarget;
  const emailInput = document.getElementById("email");
  const email = emailInput.value.trim();

  if (!email) {
    showAuthMessage("Type your email address above, then tap Forgot Password again.");
    emailInput.focus();
    return;
  }

  button.disabled = true;
  showAuthMessage("Sending...", false);
  try {
    await sendPasswordResetEmail(auth, email);
    // Firebase reports success even when no account uses this address, so don't promise an email
    showAuthMessage(`If ${email} has an account, a reset link is on its way. Check your spam folder too. If nothing arrives in a few minutes, make sure this is the email you signed up with.`, false);
  } catch (err) {
    console.error("Reset Error:", err);
    showAuthMessage({
      "auth/invalid-email": "That email address doesn't look right. Please check it and try again.",
      "auth/user-not-found": "No account uses that email address. Please check it and try again.",
      "auth/too-many-requests": "Too many attempts. Please wait a few minutes and try again.",
      "auth/network-request-failed": "Couldn't connect. Please check your internet and try again."
    }[err.code] || err.message.replace("Firebase: ", ""));
  } finally {
    button.disabled = false;
  }
});

// Authentication State Tracker
onAuthStateChanged(auth, (user) => {
  if (user) {
    currentUser = user;
    userEmailEl.textContent = user.email;
    document.getElementById("dashboard").classList.remove("hidden");
    document.getElementById("auth-card")?.classList.add("hidden");
    
    loadAppSettings(user);
    loadMedicineGroups(user);
    resetForm();
    loadPastRecords(user.uid);
  } else {
    currentUser = null;
    // The next person to sign in on this device shouldn't see this account's settings
    endReorder();
    closeSettings();
    applySettings(DEFAULT_SETTINGS);
    try { localStorage.removeItem(SETTINGS_CACHE_KEY); } catch (err) { /* storage unavailable */ }
    if (unsubscribeLogs) unsubscribeLogs();
    allPastRecords = window.allRecords = [];
    logList.innerHTML = "";
    clearCustomFoodsAndEnzymes();
    medicineGroups = { same: {}, different: {} };
    currentMedicineLists = null;
    correlationState = { ...DEFAULT_CORRELATION, results: [...DEFAULT_CORRELATION.results] };
    correlationCache = { records: null, groups: null, data: null };
    clearCorrelations();
    document.getElementById("dashboard").classList.add("hidden");
    document.getElementById("auth-card")?.classList.remove("hidden");
  }
});

// Logout Listener
document.getElementById("logout-btn")?.addEventListener("click", () => {
  signOut(auth);
});

// Tab Switcher
tabPastBtn.addEventListener("click", () => {
  tabPastBtn.style.backgroundColor = "var(--button)";
  tabNewBtn.style.backgroundColor = "var(--neutral)";
  sectionPastRecords.classList.remove("hidden");
  sectionNewEntry.classList.add("hidden");
});

// Password Visibility Toggle
document.getElementById("show-password")?.addEventListener("change", (e) => {
  const pwdInput = document.getElementById("password");
  pwdInput.type = e.target.checked ? "text" : "password";
});

// Auth Form Handler (Direct Email Authentication)
document.getElementById("auth-form")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const emailVal = document.getElementById("email").value.trim();
  const passwordVal = document.getElementById("password").value;
  
  showAuthMessage("");

  try {
    if (isSignUp) {
      await createUserWithEmailAndPassword(auth, emailVal, passwordVal);
    } else {
      await signInWithEmailAndPassword(auth, emailVal, passwordVal);
    }
  } catch (err) {
    console.error("Auth Error:", err);
    showAuthMessage(err.message.replace("Firebase: ", ""));
  }
});

// --- DYNAMIC ROW GENERATION ---

function updateWaterRowLabels() {
  const rows = waterContainer.querySelectorAll(".water-row");
  rows.forEach((row, index) => {
    const num = index + 1;
    let suffix = "th";
    if (num % 10 === 1 && num % 100 !== 11) suffix = "st";
    else if (num % 10 === 2 && num % 100 !== 12) suffix = "nd";
    else if (num % 10 === 3 && num % 100 !== 13) suffix = "rd";

    const label = row.querySelector(".water-label");
    if (label) {
      label.textContent = `${num}${suffix} Cup:`;
    }
  });
}

function addWaterRow(data = {}) {
    const row = document.createElement("div");
    row.className = "dynamic-row water-row";
    row.style.cssText = "display: flex; align-items: center; gap: 8px; margin-bottom: 6px; width: 100%;";
    
    row.innerHTML = `
      <span class="water-label" style="font-size: 0.85rem; font-weight: bold; width: 4.6875rem; text-align: left;">1st Cup:</span>
      <input type="time" class="water-time" value="${data.time || ''}" style="flex: 1; margin: 0; width: 100%; text-align: center;" />
      <button type="button" class="remove-row-btn" style="background: #e74c3c; width: 1.75rem; height: 1.75rem; padding: 0; font-size: 0.8rem; margin: 0; display: flex; align-items: center; justify-content: center;">X</button>
    `;
    
    row.querySelector(".remove-row-btn").addEventListener("click", () => {
      row.remove();
      updateWaterRowLabels();
    });
  
    waterContainer.appendChild(row);
    updateWaterRowLabels();
}

function addHerbalRow(data = {}) {
  data = escapeHtml(data);
  const row = document.createElement("div");
  row.className = "dynamic-row herbal-row";
  row.style.cssText = "display: flex; gap: 8px; margin-bottom: 6px; align-items: center;";
  
  row.innerHTML = `
    <input type="text" class="herbal-name" placeholder="Medicine Name" value="${data.name || ''}" style="flex: 2; margin: 0;" />
    <input type="time" class="herbal-time" value="${data.time || ''}" style="width: 8.125rem; margin: 0;" />
    <button type="button" class="remove-row-btn" style="background: #e74c3c; width: auto; padding: 4px 8px; font-size: 0.8rem; margin: 0;">X</button>
  `;
  
  row.querySelector(".remove-row-btn").addEventListener("click", () => row.remove());
  herbalContainer.appendChild(row);
}

function addEnteragramRow(data = {}) {
  data = escapeHtml(data);
  const row = document.createElement("div");
  row.className = "dynamic-row enteragram-row";
  row.style.cssText = "display: flex; gap: 8px; margin-bottom: 6px; align-items: center;";
  
  row.innerHTML = `
    <input type="text" class="enteragram-dose" placeholder="Dose (e.g. 1 scoop / 5mg)" value="${data.dose || ''}" style="flex: 1; margin: 0;" />
    <input type="time" class="enteragram-time" value="${data.time || ''}" style="width: 8.125rem; margin: 0;" />
    <button type="button" class="remove-row-btn" style="background: #e74c3c; width: auto; padding: 4px 8px; font-size: 0.8rem; margin: 0;">X</button>
  `;
  
  row.querySelector(".remove-row-btn").addEventListener("click", () => row.remove());
  enteragramContainer.appendChild(row);
}

function addBmRow(data = {}) {
  data = escapeHtml(data);
  const row = document.createElement("div");
  row.className = "dynamic-row bm-row";
  row.style.cssText = "border: 1px solid var(--border); padding: 8px; border-radius: 6px; margin-bottom: 8px; background: var(--surface-2);";
  
  const groupName = `bm-amt-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

  row.innerHTML = `
    <div style="display: flex; gap: 8px; margin-bottom: 6px;">
      <input type="time" class="bm-time" value="${data.time || ''}" style="flex: 1;" />
      <select class="bm-type" style="flex: 2;">
        <option value="">-- Type (1-7) --</option>
        ${[1, 2, 3, 4, 5, 6, 7].map(n => `<option value="${n}" ${data.type == n ? 'selected' : ''}>Type ${n}</option>`).join('')}
      </select>
    </div>
    <div style="display: flex; gap: 12px; align-items: center;">
      <span style="font-size: 0.85rem; font-weight: bold;">Amount:</span>
      <div style="display: flex; gap: 12px; align-items: center;">
        <label style="display: flex; flex-direction: column; align-items: center; margin: 0; cursor: pointer; font-size: 0.85rem;">
          <input type="radio" name="${groupName}" value="S" ${data.amount === 'S' ? 'checked' : ''} style="margin: 0 0 2px 0;"> S
        </label>
        <label style="display: flex; flex-direction: column; align-items: center; margin: 0; cursor: pointer; font-size: 0.85rem;">
          <input type="radio" name="${groupName}" value="M" ${data.amount === 'M' ? 'checked' : ''} style="margin: 0 0 2px 0;"> M
        </label>
        <label style="display: flex; flex-direction: column; align-items: center; margin: 0; cursor: pointer; font-size: 0.85rem;">
          <input type="radio" name="${groupName}" value="L" ${data.amount === 'L' ? 'checked' : ''} style="margin: 0 0 2px 0;"> L
        </label>
      </div>
      <input type="text" class="bm-color" placeholder="Color" value="${data.color || ''}" style="flex: 1; margin:0;" />
      <button type="button" class="remove-row-btn" style="background: #e74c3c; width: auto; padding: 4px 8px; font-size: 0.8rem; margin:0;">X</button>
    </div>
  `;

  row.querySelector(".remove-row-btn").addEventListener("click", () => {row.remove(); renderHandwashRows();});
  row.querySelector(".bm-time").addEventListener("change", renderHandwashRows);
  bmContainer.appendChild(row);
  renderHandwashRows();
}

function addTextRow(container, className, placeholder, value = "") {
  const row = document.createElement("div");
  row.className = `dynamic-row ${className}`;
  row.style.cssText = "display: flex; gap: 8px; margin-bottom: 6px;";
  row.innerHTML = `
    <input type="text" class="row-input" placeholder="${placeholder}" value="${escapeHtml(value)}" style="flex: 1; margin: 0; font-size: 0.85rem;" />
    <button type="button" class="remove-row-btn" style="background: #e74c3c; width: auto; padding: 4px 10px; font-size: 0.8rem; margin:0;">X</button>
  `;

  row.querySelector(".remove-row-btn").addEventListener("click", () => row.remove());
  container.appendChild(row);
}

function addFormulaRow(data = {}) {
    const row = document.createElement("div");
    row.className = "dynamic-row formula-row";
    row.style.cssText = "display: flex; align-items: center; gap: 8px; margin-bottom: 6px; width: 100%;";
  
    const amountValue = data.amount !== undefined ? data.amount : 12;
    const timeValue = data.time || "";
  
    row.innerHTML = `
      <!-- Scoops Input (Stretched) -->
      <input type="number" class="formula-amount" value="${amountValue}" style="flex: 1; min-width: 0; padding: 6px; border: 1px solid var(--border-strong); border-radius: 4px; font-size: 1rem; box-sizing: border-box;" />
  
      <!-- Time Input (Fixed Width to Match Enteragram) -->
      <input type="time" class="formula-time" value="${timeValue}" style="width: 8.125rem; padding: 6px; border: 1px solid var(--border-strong); border-radius: 4px; font-size: 0.85rem; text-align: center; box-sizing: border-box; flex-shrink: 0;" />
  
      <!-- Delete Button -->
      <button type="button" class="remove-row-btn" style="background: #e74c3c; color: white; border: none; border-radius: 4px; width: 1.75rem; height: 1.75rem; font-size: 0.8rem; font-weight: bold; cursor: pointer; display: flex; align-items: center; justify-content: center; flex-shrink: 0;">X</button>
    `;
  
    row.querySelector(".formula-amount").addEventListener("input", () => { row.dataset.counts = "1"; });
    row.querySelector(".remove-row-btn").addEventListener("click", () => row.remove());
    formulaContainer.appendChild(row);
}

// Event Listeners for Adding Rows
addActivityBtn?.addEventListener("click", () => addTextRow(activitiesContainer, "activity-row", "Activity Details"));
[
  ["bm", addBmBtn, addBmRow, bmContainer],
  ["water", addWaterBtn, addWaterRow, waterContainer],
  ["cromolyn", addCromolynBtn, addCromolynRow, cromolynContainer],
  ["herbal", addHerbalBtn, addHerbalRow, herbalContainer],
  ["enteragram", addEnteragramBtn, addEnteragramRow, enteragramContainer],
  ["formula", addFormulaBtn, addFormulaRow, formulaContainer],
  ["pain", addPainBtn, addPainRow, painContainer],
  ["mood", addMoodBtn, addMoodRow, moodContainer],
  ["behavior", addBehaviorBtn, addBehaviorRow, behaviorContainer]
].forEach(([section, button, addRow, container]) => {
  button?.addEventListener("click", () => {
    addRow(autoFillsTime(section) ? { time: currentTimeValue() } : {});
    // Added on purpose, so a cup or formula counts even if its time is left blank
    container.lastElementChild.dataset.counts = "1";
  });
});

// --- AUTO-FILL CURRENT TIME (off unless turned on in Settings) ---
function currentTimeValue() {
  return new Date().toTimeString().slice(0, 5);
}

function autoFillsTime(section) {
  return appSettings.autoTimeSections.includes(section);
}

// Which part of the log an element is in, named like AUTO_TIME_SECTIONS
function getTimeSection(el) {
  if (el === soupNameInput || el === soupTimeInput || el.classList.contains("soup-consumed-time")) return "soup";
  if (el.id.endsWith("-meds-time")) return el.id.replace("s-time", "");
  const medRow = el.closest(".dynamic-med-row");
  if (medRow) return medRow.dataset.section;
  const row = el.closest(".dynamic-row");
  return AUTO_TIME_SECTIONS.find(section => row?.classList.contains(`${section}-row`)) || null;
}

// The time field that belongs to the entry containing this element, if it has one
function getEntryTimeInput(el) {
  if (el === soupNameInput) return soupTimeInput;
  const medRow = el.closest(".dynamic-med-row");
  if (medRow) return document.getElementById(`${medRow.dataset.section}s-time`);
  return el.closest(".dynamic-row")?.querySelector('input[type="time"]') || null;
}

// Only fills an empty time. A recorded time is never replaced, and a time the user
// deliberately cleared stays empty.
function fillEntryTime(input) {
  if (!input || input.value || input.dataset.clearedByUser || !autoFillsTime(getTimeSection(input))) return;
  input.value = currentTimeValue();
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function handleEntryEdit(e) {
  if (e.target.type === "time") {
    if (e.target.value) delete e.target.dataset.clearedByUser;
    else e.target.dataset.clearedByUser = "1";
    return;
  }
  fillEntryTime(getEntryTimeInput(e.target));
}

logForm.addEventListener("input", handleEntryEdit);
logForm.addEventListener("change", handleEntryEdit);
logForm.addEventListener("click", (e) => {
  // Tapping an empty time field starts it at the current time
  if (e.target.type === "time") fillEntryTime(e.target);
});

// Soups whose empty time should stay empty: already saved that way, or cleared by the user
let untimedSoups = new WeakSet();

function forgetTimeMarks() {
  untimedSoups = new WeakSet();
  logForm.querySelectorAll('input[type="time"]').forEach(input => {
    delete input.dataset.clearedByUser;
    delete input.dataset.savedBlank;
  });
}

// Empty time fields of entries that are really there. Rows that were never used don't count,
// such as the starting formula and Cromolyn rows.
function getMissingTimeInputs() {
  const isUsed = row => {
    if (row.classList.contains("water-row")) return row.dataset.counts;
    if (row.classList.contains("formula-row")) return row.dataset.counts && row.querySelector(".formula-amount").value;
    if (row.classList.contains("cromolyn-row")) {
      const name = row.querySelector(".cromolyn-name").value.trim().toLowerCase();
      return name && (name !== "cromolyn" || row.dataset.counts);
    }
    return [...row.querySelectorAll('input:not([type="time"]), select')]
      .some(el => el.type === "radio" || el.type === "checkbox" ? el.checked : el.value.trim());
  };
  const inputs = [...logForm.querySelectorAll(".dynamic-row")].filter(isUsed).map(row => row.querySelector('input[type="time"]'));
  ["morning-med", "evening-med", "bedtime-med"].forEach(section => {
    const taken = [...logForm.querySelectorAll(`.${section}-row`)].some(row =>
      row.querySelector(".med-name").value.trim() && row.querySelector(".med-toggle").dataset.state === "checked");
    if (taken) inputs.push(document.getElementById(`${section}s-time`));
  });
  return inputs.filter(input => input && !input.value);
}

// Called after opening a saved log, so updating it never puts today's time on its old entries
function markSavedBlankTimes() {
  getMissingTimeInputs().forEach(input => { input.dataset.savedBlank = "1"; });
  loggedSoups.forEach(soup => { if (!soup.time) untimedSoups.add(soup); });
}

function fillMissingTimes() {
  if (!appSettings.fillTimesOnSave) return;
  const now = currentTimeValue();
  getMissingTimeInputs().forEach(input => {
    if (!input.dataset.savedBlank && !input.dataset.clearedByUser) input.value = now;
  });
  loggedSoups.forEach(soup => { if (!soup.time && !untimedSoups.has(soup)) soup.time = now; });
}

async function resetForm() {
  logForm.reset();
  forgetTimeMarks();
  editingDocIdInput.value = "";
  saveLogBtn.textContent = "Save Care Log";
  cancelEditBtn.classList.add("hidden");

  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  
  document.getElementById("log-date").value = `${year}-${month}-${day}`;
  document.getElementById("log-time").value = now.toTimeString().slice(0, 5);

  loggedSoups = [];
  renderSavedSoups();
  resetEditState();
  document.getElementById("sc-floss-other-input").style.display = "none";

  const morningList = document.getElementById("morning-meds-list");
  const eveningList = document.getElementById("evening-meds-list");
  const bedtimeList = document.getElementById("bedtime-meds-list");
  if (morningList) morningList.innerHTML = "";
  if (eveningList) eveningList.innerHTML = "";
  if (bedtimeList) bedtimeList.innerHTML = "";

  const morningTimeInput = document.getElementById("morning-meds-time");
  const eveningTimeInput = document.getElementById("evening-meds-time");
  const bedtimeTimeInput = document.getElementById("bedtime-meds-time");
  if (morningTimeInput) morningTimeInput.value = "";
  if (eveningTimeInput) eveningTimeInput.value = "";
  if (bedtimeTimeInput) bedtimeTimeInput.value = "";

  bmContainer.innerHTML = "";
  formulaContainer.innerHTML = "";
  activitiesContainer.innerHTML = "";
  waterContainer.innerHTML = "";
  herbalContainer.innerHTML = "";
  enteragramContainer.innerHTML = "";
  painContainer.innerHTML = "";
  moodContainer.innerHTML = "";
  behaviorContainer.innerHTML = "";
  cromolynContainer.innerHTML = "";
  document.getElementById("day-summary-select").value = "";
  document.getElementById("day-notes").value = "";
  document.getElementById("special-instructions-input").value = "";

  addBmRow(); 
  addFormulaRow();
  addFormulaRow();
  addTextRow(activitiesContainer, "activity-row", "#1 Activity");
  addTextRow(activitiesContainer, "activity-row", "#2 Activity");
  addWaterRow();
  addHerbalRow();     
  addEnteragramRow();
  addPainRow();
  addMoodRow();
  addBehaviorRow();
  addCromolynRow();

  // Reset Food Grid State
  const foodsGrid = document.getElementById("foods-grid");
  if (foodsGrid) {
    foodsGrid.querySelectorAll(".food-row").forEach(row => {
      const checkbox = row.querySelector("input[name='food-check']");
      const amountInput = row.querySelector("input[name='food-amount']");
      
      if (checkbox) checkbox.checked = false;
      if (amountInput) amountInput.value = "";
    });
  }

  // Reload medications and restore custom/highlighted foods from settings
  await Promise.all([
    loadUserMedications(),
    typeof loadUserCustomFoods === "function" ? loadUserCustomFoods() : Promise.resolve(),
    typeof loadUserCustomEnzymes === "function" ? loadUserCustomEnzymes() : Promise.resolve()
  ]);
}

cancelEditBtn.addEventListener("click", () => {
  const isConfirmed = confirm("Are you sure you want to cancel editing? Any unsaved changes will be lost.");
  
  if (isConfirmed) {
    resetForm();
  }
});

// --- EXTRACT FORM DATA ---
function getFormData() {
  const bmData = [];
  document.querySelectorAll(".bm-row").forEach(row => {
    const time = row.querySelector(".bm-time").value;
    const type = row.querySelector(".bm-type").value;
    const color = row.querySelector(".bm-color").value;
    const checkedRadio = row.querySelector("input[type='radio']:checked");
    const amount = checkedRadio ? checkedRadio.value : "";
    if (time || type || color || amount) {
      bmData.push({ time, type, amount, color });
    }
  });

  const extractMedSection = (prefix, timeInputId) => {
    const list = [];
    document.querySelectorAll(`.${prefix}-row`).forEach(row => {
      const name = row.querySelector(".med-name")?.value.trim() || "";
      const dosage = row.querySelector(".med-dosage")?.value.trim() || "";
      const active = row.querySelector(".med-toggle")?.getAttribute("data-state") || "checked";
      const notes = row.querySelector(".med-notes")?.value.trim() || "";
  
      if (name || dosage || notes) {
        list.push({ name, dosage, active, notes });
      }
    });
  
    return {
      timeTaken: document.getElementById(timeInputId)?.value || "",
      list: list
    };
  };
  
  const morningMeds = extractMedSection("morning-med", "morning-meds-time");
  const eveningMeds = extractMedSection("evening-med", "evening-meds-time");
  const bedtimeMeds = extractMedSection("bedtime-med", "bedtime-meds-time");

  // Capture handwashing status per BM
  const handwashStatus = [];
  document.querySelectorAll("#bm-handwash-container .bm-handwash-row").forEach((row, index) => {
    const checked = row.querySelector(`input[name="handwash_bm_${index}"]:checked`);
    handwashStatus.push(checked ? checked.value : "");
  });

  const flossSelect = document.getElementById("sc-floss-select")?.value || "";
  const flossOther = document.getElementById("sc-floss-other-input")?.value.trim() || "";

  const selfCare = {
    brushTeeth: {
      morning: document.getElementById("sc-brush-morning")?.checked || false,
      evening: document.getElementById("sc-brush-evening")?.checked || false
    },
    flossTeeth: flossSelect === "Other" ? (flossOther || "Other") : flossSelect,
    washHandsAfterBm: handwashStatus,
    walkMinutes: document.getElementById("sc-walk-minutes")?.value.trim() || "",
    sleepHours: document.getElementById("sc-sleep-hours")?.value.trim() || ""
  };

  const getValues = (selector) => {
    const vals = [];
    document.querySelectorAll(selector).forEach(row => {
      const input = row.querySelector(".row-input");
      if (input && input.value) {
        vals.push(input.value.trim());
      }
    });
    return vals;
  };

  const waterData = [];
  document.querySelectorAll(".water-row").forEach(row => {
    const time = row.querySelector(".water-time").value;
    if (time || row.dataset.counts) waterData.push({ time });
  });

  const formulaEntries = [];
  document.querySelectorAll(".formula-row").forEach(row => {
    const amountInput = row.querySelector(".formula-amount");
    const timeInput = row.querySelector(".formula-time");
    // Without a time, a row that was never touched is just the default and wasn't taken. Rows that
    // were added, had their scoops changed, or were already saved are kept.
    if (timeInput?.value || (row.dataset.counts && amountInput?.value)) {
      formulaEntries.push({
        amount: amountInput ? Number(amountInput.value) : 12,
        time: timeInput ? timeInput.value : ""
      });
    }
  });

  const herbalMeds = [];
  document.querySelectorAll(".herbal-row").forEach(row => {
    const name = row.querySelector(".herbal-name").value.trim();
    const time = row.querySelector(".herbal-time").value;
    if (name || time) herbalMeds.push({ name, time });
  });

  const enteragramDoses = [];
  document.querySelectorAll(".enteragram-row").forEach(row => {
    const dose = row.querySelector(".enteragram-dose").value.trim();
    const time = row.querySelector(".enteragram-time").value;
    if (dose || time) enteragramDoses.push({ dose, time });
  });

  const cromolynMeds = [];
  document.querySelectorAll(".cromolyn-row").forEach(row => {
    const name = row.querySelector(".cromolyn-name").value.trim();
    const time = row.querySelector(".cromolyn-time").value;
    if (name || time) cromolynMeds.push({ name, time });
  });

  // Updated Food Extraction Section
  const foodData = [];
  document.querySelectorAll("#foods-grid .food-row").forEach(row => {
    const checkbox = row.querySelector("input[name='food-check']");
    const amountInput = row.querySelector("input[name='food-amount']");
    const unitLabel = row.querySelector(".unit-label");
    const isHighlighted = row.classList.contains("new-food-highlight");

    const rawAmount = amountInput ? amountInput.value.trim() : "";
    const unit = unitLabel ? unitLabel.textContent.trim() : "";
    const formattedAmount = rawAmount ? `${rawAmount} ${unit}`.trim() : "";

    if (checkbox && (checkbox.checked || rawAmount !== "")) {
      foodData.push({
        name: checkbox.value,
        checked: checkbox.checked,
        amount: rawAmount,          // Pure number string, e.g., "2"
        unit: unit,                // Unit label string, e.g., "T"
        formattedAmount: formattedAmount, // Combined string, e.g., "2 T"
        isHighlighted: isHighlighted 
      });
    }
  });

  const painLogs = [];
  document.querySelectorAll(".pain-row").forEach(row => {
    const level = row.querySelector(".pain-level").value;
    const time = row.querySelector(".pain-time").value;
    if (level || time) painLogs.push({ level, time });
  });

  const moodLogs = [];
  document.querySelectorAll(".mood-row").forEach(row => {
    const zone = row.querySelector(".mood-zone").value;
    const time = row.querySelector(".mood-time").value;
    if (zone || time) moodLogs.push({ zone, time });
  });

  const behaviorLogs = [];
  document.querySelectorAll(".behavior-row").forEach(row => {
    const selectEl = row.querySelector(".behavior-type");
    const customEl = row.querySelector(".behavior-custom");
    const time = row.querySelector(".behavior-time").value;

    const type = customEl ? customEl.value.trim() : (selectEl ? selectEl.value : "");

    if (type || time) {
      behaviorLogs.push({ type, time });
    }
  });

  // Ensure DOM soup consumption times sync back to loggedSoups before saving
  document.querySelectorAll(".soup-consumed-time").forEach(input => {
    const idx = input.getAttribute("data-index");
    if (idx !== null && loggedSoups[idx]) {
      loggedSoups[idx].consumedTime = input.value;
    }
  });

  // Local date fallback calculation
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  const localToday = `${year}-${month}-${day}`;

  const specialInstructionsText = document.getElementById("special-instructions-input")?.value.trim() || "";

  const dayNotesText = document.getElementById("day-notes")?.value.trim() || ""; 

  return {
    date: document.getElementById("log-date")?.value || localToday,
    time: document.getElementById("log-time")?.value || "",
    morningMeds,
    eveningMeds,
    bedtimeMeds,
    waterGoal: parseFloat(document.getElementById("water-goal-input")?.value) || 8,
    formulaGoal: parseFloat(document.getElementById("formula-goal-input")?.value) || 80,
    bowelMovements: bmData,
    cromolynMeds,
    herbalMeds,
    enteragramDoses,
    formulaHydration: formulaEntries,
    warmWater: waterData,
    activities: getValues(".activity-row"),
    enzymes: {
      noFenol: { checked: document.getElementById("enzyme-no-fenol")?.checked || false, notes: document.getElementById("enzyme-no-fenol-notes")?.value || "" },
      carbDgts: { checked: document.getElementById("enzyme-carb-dgts")?.checked || false, notes: document.getElementById("enzyme-carb-dgts-notes")?.value || "" },
      chew: { checked: document.getElementById("enzyme-chew")?.checked || false, notes: document.getElementById("enzyme-chew-notes")?.value || "" },
      ...collectCustomEnzymes()
    },
    soups: loggedSoups,
    foods: foodData,
    painLogs,
    moodLogs,
    behaviorLogs,
    daySummary: document.getElementById("day-summary-select")?.value || "", 
    notes: dayNotesText,
    specialInstructions: specialInstructionsText,
    selfCare,
    updatedAt: new Date()
  };
}

// --- SAVE / EDIT FIRESTORE LOG ---
logForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!currentUser) return;

  // 1. Guard check: prevent execution if button is already processing
  if (saveLogBtn.disabled) return;

  try {
    // 2. Instantly lock the button and indicate progress
    saveLogBtn.disabled = true;
    const isEditing = Boolean(editingDocIdInput.value);
    saveLogBtn.textContent = isEditing ? "Updating..." : "Saving...";

    // 3. Collect data and perform write
    fillMissingTimes();
    const logData = getFormData();
    const editingId = editingDocIdInput.value;

    if (editingId) {
      const before = allPastRecords.find(r => r.docId === editingId)?.data;
      await setDoc(doc(db, "users", currentUser.uid, "logs", editingId), logData, { merge: true });
      await applyLogChangesToDefaults(editingId, before, logData);
      alert("Care Log updated successfully!");
    } else {
      await addDoc(collection(db, "users", currentUser.uid, "logs"), logData);
      alert("Care Log saved successfully!");
    }

    showViewModal(logData);
    resetForm();
  } catch (err) {
    console.error("Error saving record: ", err);
    alert("Error saving record. Please try again.");
  } finally {
    // 4. Always re-enable button and restore UI text
    saveLogBtn.disabled = false;
    saveLogBtn.textContent = editingDocIdInput.value ? "Update Care Log" : "Save Care Log";
  }
});

// Populate Form for Editing
function populateFormForEdit(id, data) {
  medLoadNumber++; // drop default meds that are still loading
  forgetTimeMarks();
  editingDocIdInput.value = id;
  saveLogBtn.textContent = "Update Care Log";
  cancelEditBtn.classList.remove("hidden");

  document.getElementById("log-date").value = data.date || "";
  document.getElementById("log-time").value = data.time || "";

  bmContainer.innerHTML = "";
  if (data.bowelMovements && data.bowelMovements.length > 0) {
    data.bowelMovements.forEach(bm => addBmRow(bm));
  } else {
    addBmRow();
  }

  waterContainer.innerHTML = "";
  if (Array.isArray(data.warmWater) && data.warmWater.length > 0) {
    data.warmWater.forEach(w => {
      addWaterRow(typeof w === "string" ? { time: w } : w);
      waterContainer.lastElementChild.dataset.counts = "1";
    });
  } else {
    addWaterRow();
  }

  herbalContainer.innerHTML = "";
  if (Array.isArray(data.herbalMeds) && data.herbalMeds.length > 0) {
    data.herbalMeds.forEach(h => addHerbalRow(h));
  } else {
    addHerbalRow();
  }

  enteragramContainer.innerHTML = "";
  if (Array.isArray(data.enteragramDoses) && data.enteragramDoses.length > 0) {
    data.enteragramDoses.forEach(e => addEnteragramRow(e));
  } else {
    addEnteragramRow();
  }

  cromolynContainer.innerHTML = "";
  if (Array.isArray(data.cromolynMeds) && data.cromolynMeds.length > 0) {
    data.cromolynMeds.forEach(m => addCromolynRow(m));
  } else {
    addCromolynRow({ name: "" });
  }

  formulaContainer.innerHTML = "";
  if (data.formulaHydration && data.formulaHydration.length > 0) {
    data.formulaHydration.forEach(f => {
      if (typeof f === "object" && f !== null) {
        addFormulaRow(f);
      } else {
        addFormulaRow({ amount: f, time: "" });
      }
      formulaContainer.lastElementChild.dataset.counts = "1";
    });
  } else {
    addFormulaRow({ amount: "" }); // blank, so the default scoops aren't added to an old log
  }

  activitiesContainer.innerHTML = "";
  if (data.activities && data.activities.length > 0) {
    data.activities.forEach(a => {
      const text = typeof a === "object" && a ? [a.name, a.time && `(${formatTo12Hour(a.time)})`].filter(Boolean).join(" ") : a;
      addTextRow(activitiesContainer, "activity-row", "Activity Details", text);
    });
  } else {
    addTextRow(activitiesContainer, "activity-row", "Activity Details");
  }

  painContainer.innerHTML = "";
  if (Array.isArray(data.painLogs) && data.painLogs.length > 0) {
    data.painLogs.forEach(p => addPainRow(p));
  } else {
    addPainRow();
  }

  moodContainer.innerHTML = "";
  if (Array.isArray(data.moodLogs) && data.moodLogs.length > 0) {
    data.moodLogs.forEach(m => addMoodRow(m));
  } else {
    addMoodRow();
  }

  behaviorContainer.innerHTML = "";
  if (Array.isArray(data.behaviorLogs) && data.behaviorLogs.length > 0) {
    data.behaviorLogs.forEach(b => addBehaviorRow(b));
  } else {
    addBehaviorRow();
  }

  const enzymes = data.enzymes || {};
  document.getElementById("enzyme-no-fenol").checked = !!enzymes.noFenol?.checked;
  document.getElementById("enzyme-no-fenol-notes").value = enzymes.noFenol?.notes || "";
  document.getElementById("enzyme-carb-dgts").checked = !!enzymes.carbDgts?.checked;
  document.getElementById("enzyme-carb-dgts-notes").value = enzymes.carbDgts?.notes || "";
  document.getElementById("enzyme-chew").checked = !!enzymes.chew?.checked;
  document.getElementById("enzyme-chew-notes").value = enzymes.chew?.notes || "";
  applyCustomEnzymeValues(enzymes);

  // Populate Morning Meds
  const morningList = document.getElementById("morning-meds-list");
  const morningTimeEl = document.getElementById("morning-meds-time");

  if (morningList) {
    morningList.innerHTML = "";
    if (data.morningMeds) {
      if (morningTimeEl) morningTimeEl.value = data.morningMeds.timeTaken || "";
      const list = Array.isArray(data.morningMeds.list) ? data.morningMeds.list : (Array.isArray(data.morningMeds) ? data.morningMeds : []);
      list.forEach(med => morningList.appendChild(createMedRow("morning-med", med)));
    }
  }

  // Populate Evening Meds
  const eveningList = document.getElementById("evening-meds-list");
  const eveningTimeEl = document.getElementById("evening-meds-time");

  if (eveningList) {
    eveningList.innerHTML = "";
    if (data.eveningMeds) {
      if (eveningTimeEl) eveningTimeEl.value = data.eveningMeds.timeTaken || "";
      const list = Array.isArray(data.eveningMeds.list) ? data.eveningMeds.list : (Array.isArray(data.eveningMeds) ? data.eveningMeds : []);
      list.forEach(med => eveningList.appendChild(createMedRow("evening-med", med)));
    }
  }

  // Populate Bedtime Meds
  const bedtimeList = document.getElementById("bedtime-meds-list");
  const bedtimeTimeEl = document.getElementById("bedtime-meds-time");

  if (bedtimeList) {
    bedtimeList.innerHTML = "";
    if (data.bedtimeMeds) {
      if (bedtimeTimeEl) bedtimeTimeEl.value = data.bedtimeMeds.timeTaken || "";
      const list = Array.isArray(data.bedtimeMeds.list) ? data.bedtimeMeds.list : (Array.isArray(data.bedtimeMeds) ? data.bedtimeMeds : []);
      list.forEach(med => bedtimeList.appendChild(createMedRow("bedtime-med", med)));
    }
  }

  // 1. Reset the food grid and any soup that was being typed or edited
  clearGridSelection();
  resetEditState();

  // 2. Populate standalone foods / foodData array if saved in this log
  const foodsToPopulate = data.foodData || data.foods;
  if (Array.isArray(foodsToPopulate) && foodsToPopulate.length > 0) {
    const gridContainer = document.getElementById("foods-grid");

    foodsToPopulate.forEach(food => {
      // Extract properties safely from both string items and object items
      const foodName = (typeof food === "object" ? food.name : food) || "";
      const isChecked = typeof food === "object" ? (food.checked !== false) : true;
      const foodUnit = typeof food === "object" ? food.unit || "" : "";
      
      // Handle numeric extraction if legacy data saved amount as "2 T"
      let rawAmount = typeof food === "object" ? food.amount || "" : "";
      if (typeof rawAmount === "string") {
        // Keeps numbers and decimals (e.g. "2.5 T" -> "2.5")
        rawAmount = rawAmount.replace(/[^0-9.]/g, ""); 
      }

      if (!foodName) return;

      // Find existing input row in grid
      const existingCheckbox = Array.from(
        document.querySelectorAll("#foods-grid input[type='checkbox']")
      ).find(cb => cb.value.toLowerCase().trim() === foodName.toLowerCase().trim());

      if (existingCheckbox) {
        existingCheckbox.checked = isChecked;
        const row = existingCheckbox.closest(".food-row");
        const amountInput = row?.querySelector("input[name='food-amount'], input[type='text'], input[type='number']");
        if (amountInput) amountInput.value = rawAmount;
      } else {
        // If the food row does not exist in the DOM, create and append it with unit
        if (gridContainer && typeof createFoodRowElement === "function") {
          const newRow = createFoodRowElement(foodName, foodUnit, rawAmount, isChecked, !!food.isHighlighted);
          gridContainer.appendChild(newRow);
        }
      }
    });
  }

  // Load saved soups into state and ensure consumedTime exists
  if (Array.isArray(data.soups)) {
    loggedSoups = data.soups.map(s => ({
      ...s,
      consumedTime: s.consumedTime !== undefined ? s.consumedTime : (s.time || "")
    }));
  } else if (Array.isArray(data.foods) && data.foods.length > 0) {
    // Legacy conversion
    loggedSoups = [{
      name: "Restored Soup",
      time: data.time || "",
      consumedTime: data.time || "",
      ingredients: [...data.foods]
    }];
  } else {
    loggedSoups = [];
  }
  
  renderSavedSoups();

  // Populate Self-Care Section
  const selfCare = data.selfCare || {};
  document.getElementById("sc-brush-morning").checked = !!selfCare.brushTeeth?.morning;
  document.getElementById("sc-brush-evening").checked = !!selfCare.brushTeeth?.evening;

  // Handle Floss Teeth dropdown & "Other" text box
  const flossVal = selfCare.flossTeeth || "";
  const flossSelectEl = document.getElementById("sc-floss-select");
  const flossOtherEl = document.getElementById("sc-floss-other-input");

  if (flossSelectEl && flossOtherEl) {
    const standardOptions = ["Morning", "After Breakfast", "After Lunch", "Afternoon", "After Dinner", "Evening"];
    
    if (standardOptions.includes(flossVal)) {
      flossSelectEl.value = flossVal;
      flossOtherEl.style.display = "none";
      flossOtherEl.value = "";
    } else if (flossVal) {
      flossSelectEl.value = "Other";
      flossOtherEl.style.display = "inline-block";
      flossOtherEl.value = flossVal;
    } else {
      flossSelectEl.value = "";
      flossOtherEl.style.display = "none";
      flossOtherEl.value = "";
    }
  }

  document.getElementById("sc-walk-minutes").value = selfCare.walkMinutes || "";
  document.getElementById("sc-sleep-hours").value = selfCare.sleepHours || "";

  if (Array.isArray(selfCare.washHandsAfterBm)) {
    document.querySelectorAll(".bm-row").forEach((row, index) => {
      row.dataset.handwash = selfCare.washHandsAfterBm[index] || "";
    });
  }
  renderHandwashRows();

  const specialInstructionsEl = document.getElementById("special-instructions-input");
  const dayNotesEl = document.getElementById("day-notes");

  document.getElementById("day-summary-select").value = data.daySummary || "";
  if (dayNotesEl) dayNotesEl.value = data.notes || "";
  if (specialInstructionsEl) specialInstructionsEl.value = data.specialInstructions || "";
  markSavedBlankTimes();

  tabNewBtn.click();
}

// Pain Row Generator
function addPainRow(data = {}) {
    const row = document.createElement("div");
    row.className = "dynamic-row pain-row";
    row.style.cssText = "display: flex; gap: 8px; margin-bottom: 6px; align-items: center;";

    row.innerHTML = `
        <select class="pain-level" style="flex: 2; margin: 0;">
        <option value="">-- Select Pain Level --</option>
        <option value="No Pain" ${data.level === 'No Pain' ? 'selected' : ''}>No pain</option>
        <option value="Minor Pain" ${data.level === 'Minor Pain' ? 'selected' : ''}>Minor pain</option>
        <option value="Medium Pain" ${data.level === 'Medium Pain' ? 'selected' : ''}>Medium pain</option>
        <option value="Severe Pain" ${data.level === 'Severe Pain' ? 'selected' : ''}>Severe pain</option>
        </select>
        <input type="time" class="pain-time" value="${data.time || ''}" style="width: 8.125rem; margin: 0; text-align: center;" />
        <button type="button" class="remove-row-btn" style="background: #e74c3c; width: 1.75rem; height: 1.75rem; padding: 0; font-size: 0.8rem; margin: 0; display: flex; align-items: center; justify-content: center;">X</button>
    `;

    row.querySelector(".remove-row-btn").addEventListener("click", () => row.remove());
    painContainer.appendChild(row);
}

// Mood Row Generator
function addMoodRow(data = {}) {
    const row = document.createElement("div");
    row.className = "dynamic-row mood-row";
    row.style.cssText = "display: flex; gap: 8px; margin-bottom: 6px; align-items: center;";
    
    row.innerHTML = `
      <select class="mood-zone" style="flex: 2; margin: 0;">
        <option value="">-- Select Mood Zone --</option>
        <option value="Blue Zone" ${data.zone === 'Blue Zone' ? 'selected' : ''}>🔵 Blue Zone</option>
        <option value="Green Zone" ${data.zone === 'Green Zone' ? 'selected' : ''}>🟢 Green Zone</option>
        <option value="Yellow Zone" ${data.zone === 'Yellow Zone' ? 'selected' : ''}>🟡 Yellow Zone</option>
        <option value="Red Zone" ${data.zone === 'Red Zone' ? 'selected' : ''}>🔴 Red Zone</option>
      </select>
      <input type="time" class="mood-time" value="${data.time || ''}" style="width: 8.125rem; margin: 0; text-align: center;" />
      <button type="button" class="remove-row-btn" style="background: #e74c3c; width: 1.75rem; height: 1.75rem; padding: 0; font-size: 0.8rem; margin: 0; display: flex; align-items: center; justify-content: center;">X</button>
    `;
    
    row.querySelector(".remove-row-btn").addEventListener("click", () => row.remove());
    moodContainer.appendChild(row);
  }

// Behavior Row Generator
function addBehaviorRow(data = {}) {
    data = escapeHtml(data);
    const row = document.createElement("div");
    row.className = "dynamic-row behavior-row";
    row.style.cssText = "display: flex; gap: 8px; margin-bottom: 6px; align-items: center;";
    
    // Check if saved data is custom text (not one of the predefined options)
    const predefined = ["Screaming", "Throwing", "Hyperactivity",""];
    const isCustom = data.type && !predefined.includes(data.type);
  
    row.innerHTML = `
      <div class="behavior-input-wrapper" style="flex: 2; display: flex; gap: 4px;">
        ${isCustom ? `
          <input type="text" class="behavior-custom" placeholder="Specify behavior..." value="${data.type}" style="flex: 1; margin: 0;" />
          <button type="button" class="reset-dropdown-btn" title="Back to dropdown" style="width: 1.75rem; padding: 0; background: var(--neutral);">↺</button>
        ` : `
          <select class="behavior-type" style="width: 100%; margin: 0;">
            <option value="">-- Select Behavior --</option>
            <option value="Screaming" ${data.type === 'Screaming' ? 'selected' : ''}>Screaming</option>
            <option value="Throwing" ${data.type === 'Throwing' ? 'selected' : ''}>Throwing</option>
            <option value="Hyperactivity" ${data.type === 'Hyperactivity' ? 'selected' : ''}>Hyperactivity</option>
            <option value="Other">Other...</option>
          </select>
        `}
      </div>
      <input type="time" class="behavior-time" value="${data.time || ''}" style="width: 8.125rem; margin: 0; text-align: center;" />
      <button type="button" class="remove-row-btn" style="background: #e74c3c; width: 1.75rem; height: 1.75rem; padding: 0; font-size: 0.8rem; margin: 0; display: flex; align-items: center; justify-content: center;">X</button>
    `;
  
    const wrapper = row.querySelector(".behavior-input-wrapper");
  
    // Handle switching to text input when "Other" is selected
    row.addEventListener("change", (e) => {
      if (e.target.classList.contains("behavior-type") && e.target.value === "Other") {
        wrapper.innerHTML = `
          <input type="text" class="behavior-custom" placeholder="Specify behavior..." style="flex: 1; margin: 0;" />
          <button type="button" class="reset-dropdown-btn" title="Back to dropdown" style="width: 1.75rem; padding: 0; background: var(--neutral);">↺</button>
        `;
        wrapper.querySelector(".behavior-custom").focus();
      }
    });
  
    // Handle switching back to dropdown if user clicks reset ↺
    row.addEventListener("click", (e) => {
      if (e.target.classList.contains("reset-dropdown-btn")) {
        wrapper.innerHTML = `
          <select class="behavior-type" style="width: 100%; margin: 0;">
            <option value="">-- Select Behavior --</option>
            <option value="Screaming">Screaming</option>
            <option value="Throwing">Throwing</option>
            <option value="Hyperactivity">Hyperactivity</option>
            <option value="Other">Other...</option>
          </select>
        `;
      }
    });
  
    row.querySelector(".remove-row-btn").addEventListener("click", () => row.remove());
    behaviorContainer.appendChild(row);
}

function addCromolynRow(data = {}) {
    data = escapeHtml(data);
    const row = document.createElement("div");
    row.className = "dynamic-row cromolyn-row";
    row.style.cssText = "display: flex; gap: 8px; margin-bottom: 6px; align-items: center;";
  
    row.innerHTML = `
      <input type="text" class="cromolyn-name" placeholder="Medicine Name" value="${data.name ?? 'Cromolyn'}" style="flex: 1; margin: 0;" />
      <input type="time" class="cromolyn-time" value="${data.time || ''}" style="width: 8.125rem; margin: 0; text-align: center;" />
      <button type="button" class="remove-row-btn" style="background: #e74c3c; width: 1.75rem; height: 1.75rem; padding: 0; font-size: 0.8rem; margin: 0; display: flex; align-items: center; justify-content: center;">X</button>
    `;
  
    row.querySelector(".remove-row-btn").addEventListener("click", () => row.remove());
    row.querySelector(".cromolyn-name").addEventListener("input", () => { row.dataset.counts = "1"; });
    cromolynContainer.appendChild(row);
}

function formatTo12Hour(time24) {
    if (!time24) return 'N/A';
    const [hoursStr, minutes] = time24.split(':');
    let hours = parseInt(hoursStr, 10);
    if (isNaN(hours)) return time24; 
    
    const ampm = hours >= 12 ? 'PM' : 'AM';
    hours = hours % 12 || 12; 
    return `${hours}:${minutes} ${ampm}`;
}

// Render read-only record details
function showViewModal(data) {
  data = escapeHtml(data);
  const modal = document.getElementById("view-modal");
  const modalBody = document.getElementById("view-modal-body");

  // Helper function to render medication lists cleanly
  const renderMedSection = (medSectionData) => {
    if (!medSectionData || !Array.isArray(medSectionData.list) || medSectionData.list.length === 0) {
      return '<li>None recorded</li>';
    }
  
    const timeStr = medSectionData.timeTaken ? ` (Time Taken: ${formatTo12Hour(medSectionData.timeTaken)})` : '';
    const items = medSectionData.list.map(med => {
      const nameStr = med.name ? `<strong></strong> ${med.name}` : '<strong></strong> Unnamed';
      const doseStr = med.dosage ? ` | <strong></strong> ${med.dosage}` : '';
      
      let statusBadge = '';
      if (med.active === 'checked') statusBadge = ' | <strong></strong> Active';
      else if (med.active === 'discontinued') statusBadge = ' | <strong></strong> Discontinued';
      else if (med.active === 'unchecked') statusBadge = ' | <strong></strong> Inactive';
  
      const notesStr = med.notes ? ` | <strong>Notes:</strong> ${med.notes}` : '';
  
      return `<li>${nameStr}${doseStr}${statusBadge}${notesStr}</li>`;
    }).join('');
  
    return `${timeStr ? `<div style="margin-bottom: 4px; font-size: 0.85rem; color: var(--text-4);">${timeStr}</div>` : ''}${items}`;
  };

  // Calculate total formula scoops dynamically
  const totalFormulaScoops = data.formulaHydration?.reduce((sum, item) => {
    const amountStr = typeof item === 'object' ? (item.amount || item.scoops || "") : item;
    const scoops = parseFloat(amountStr) || 0;
    return sum + scoops;
  }, 0) || 0;

  const sc = data.selfCare || {};
  const brushTeethStr = [
    sc.brushTeeth?.morning ? "Morning" : "",
    sc.brushTeeth?.evening ? "Evening" : ""
  ].filter(Boolean).join(", ") || "None recorded";

  const flossTeethStr = data.selfCare?.flossTeeth || "None recorded";

  const handwashList = Array.isArray(sc.washHandsAfterBm) && sc.washHandsAfterBm.length > 0
    ? sc.washHandsAfterBm.map((status, i) => `BM #${i + 1}: ${status ? status.toUpperCase() : 'Not recorded'}`).join(", ")
    : "No BM logs recorded";

  // Process Enzymes
  const enzymeList = [
    { key: "noFenol", label: "No-Fenol" },
    { key: "carbDgts", label: "Carb Digest" },
    { key: "chew", label: "Chewable" }
  ];

  const customEnzymeEntries = data.enzymes
    ? Object.entries(data.enzymes)
        .filter(([k, v]) => k.startsWith("custom_") && v && v.name)
        .map(([k, v]) => ({ key: k, label: v.name }))
    : [];

  const activeEnzymes = data.enzymes
    ? [...enzymeList, ...customEnzymeEntries]
        .filter(e => data.enzymes[e.key]?.checked)
        .map(e => {
          const rawVal = data.enzymes[e.key]?.notes || "";
          const amountStr = rawVal ? ` - Amount: ${rawVal}` : "";
          return `<li><strong>${e.label}</strong>${amountStr}</li>`;
        })
    : [];

  modalBody.innerHTML = `
    <div style="padding-top: 15px; margin-bottom: 12px; text-align: left;">
        <br>
        <br>
        <h3 style="margin: 0; color: var(--heading); font-size: 1.3rem;">📅 Care Log Summary</h3>
        <p style="margin: 6px 0 0 0; color: var(--text-3); font-size: 0.95rem; font-weight: bold;">
            Date: <span style="font-weight: normal; color: var(--text-2);">${data.date || 'N/A'}</span>
        </p>
        <p style="margin: 2px 0 0 0; color: var(--text-3); font-size: 0.9rem;">
            Log Entry Time: <span style="font-weight: normal; color: var(--text-2);">${formatTo12Hour(data.time)}</span>
        </p>
    </div>
    <hr style="border: 0; border-top: 1px solid var(--border); margin: 10px 0 15px 0;" />

    <p><strong>Bowel Movements:</strong></p>
    <ul>
      ${data.bowelMovements?.length 
        ? data.bowelMovements.map(bm => `<li>Time: ${formatTo12Hour(bm.time)} | Type: ${bm.type || 'N/A'} | Amount: ${bm.amount || 'N/A'} | Color: ${bm.color || 'N/A'}</li>`).join('')
        : '<li>None recorded</li>'}
    </ul>

    <p><strong>Warm Water Log:</strong></p>
    <ul>
      ${Array.isArray(data.warmWater) && data.warmWater.length 
        ? data.warmWater.map((w, idx) => `<li>Cup ${idx + 1}: at ${formatTo12Hour(typeof w === 'object' ? w.time : w)}</li>`).join('')
        : '<li>None recorded</li>'}
    </ul>

    <p><strong>Cromolyn & Other Meds:</strong></p>
    <ul>
    ${data.cromolynMeds?.length 
        ? data.cromolynMeds.map(m => `<li>${m.name || 'Unnamed'}: at ${formatTo12Hour(m.time)}</li>`).join('') 
        : '<li>None recorded</li>'}
    </ul>

    <p><strong>Morning Meds:</strong></p>
    <ul>
      ${renderMedSection(data.morningMeds)}
    </ul>

    <p><strong>Evening Meds:</strong></p>
    <ul>
      ${renderMedSection(data.eveningMeds)}
    </ul>

    <p><strong>Bedtime Meds:</strong></p>
    <ul>
      ${renderMedSection(data.bedtimeMeds)}
    </ul>

    <p><strong>Herbal Meds:</strong></p>
    <ul>
      ${data.herbalMeds?.length 
        ? data.herbalMeds.map(h => `<li>${h.name || 'Unnamed'}: at ${formatTo12Hour(h.time)}</li>`).join('') 
        : '<li>None recorded</li>'}
    </ul>

    <p><strong>Enteragram:</strong></p>
    <ul>
      ${data.enteragramDoses?.length 
        ? data.enteragramDoses.map(e => `<li>Dose: ${e.dose || 'N/A'} at ${formatTo12Hour(e.time)}</li>`).join('') 
        : '<li>None recorded</li>'}
    </ul>

    <p><strong>Formula (Total Scoops Today: ${totalFormulaScoops}):</strong></p>
    <ul>
      ${data.formulaHydration?.length 
        ? data.formulaHydration.map(f => `<li>${typeof f === 'object' ? `${f.name || 'Formula'}: ${f.amount ? `${f.amount} scoops` : ''} at ${formatTo12Hour(f.time)}` : f}</li>`).join('') 
        : '<li>None recorded</li>'}
    </ul>

    <p><strong>Enzymes:</strong></p>
    <ul>
      ${activeEnzymes.length 
        ? activeEnzymes.join('') 
        : '<li>None recorded</li>'}
    </ul>

    <p><strong>Soups & Ingredients:</strong></p>
    <ul>
      ${Array.isArray(data.soups) && data.soups.length > 0
        ? data.soups.map(s => {
            const createdTimeStr = s.time ? ` (Created: ${formatTo12Hour(s.time)})` : '';
            const consumedTimeStr = s.consumedTime ? ` - Eaten at ${formatTo12Hour(s.consumedTime)}` : '';
            
            // Render individual ingredients list
            let ingredientsMarkup = '';
            if (Array.isArray(s.ingredients) && s.ingredients.length > 0) {
              const items = s.ingredients.map(ing => {
                const ingName = ing.name ? ing.name.replace(/_/g, " ") : 'Ingredient';
                const ingAmt = ing.amount || ing.quantity || '';
                const ingUnit = ing.unit || '';
                const amtDisplay = ingAmt ? ` - ${ingAmt}${ingUnit ? ` ${ingUnit}` : ''}` : '';
                
                // Highlight style defined per ingredient
                const highlightStyle = (ing.isHighlighted || ing.highlighted)
                  ? 'background-color: #fafa00; padding: 2px 6px; border-radius: 4px; font-weight: bold;'
                  : '';

                return `<li style="margin-left: 15px;"><span style="${highlightStyle}">${ingName}</span>${amtDisplay}</li>`;
              }).join('');
              ingredientsMarkup = `<ul style="margin: 2px 0 6px 0;">${items}</ul>`;
            } else {
              ingredientsMarkup = '<div style="margin-left: 15px; color: var(--text-4);">No ingredients listed</div>';
            }

            return `<li><strong>${s.name}</strong>${createdTimeStr}${consumedTimeStr}${ingredientsMarkup}</li>`;
          }).join('') 
        : '<li>None recorded</li>'
      }
    </ul>

    ${Array.isArray(data.foods) && data.foods.length ? `
      <p><strong>Other Foods:</strong></p>
      <ul>
        ${data.foods.map(f => `<li>${(f.name || "Food").replace(/_/g, " ")}${f.amount ? ` - ${f.amount} ${f.unit || ""}` : ""}</li>`).join("")}
      </ul>` : ""}

    <p><strong>Self-Care:</strong></p>
    <ul style="margin: 4px 0; padding-left: 20px;">
      <li><strong>Brush Teeth:</strong> ${brushTeethStr}</li>
      <li><strong>Floss Teeth:</strong> ${flossTeethStr}</li>
      <li><strong>Handwashing (after BM):</strong> ${handwashList}</li>
      <li><strong>Walk:</strong> ${sc.walkMinutes ? `${sc.walkMinutes} minutes` : 'None recorded'}</li>
      <li><strong>Sleep:</strong> ${sc.sleepHours ? `${sc.sleepHours} hours` : 'None recorded'}</li>
    </ul>

    <p><strong>Activities:</strong></p>
    <ul>
      ${data.activities?.length 
        ? data.activities.map(a => `<li>${typeof a === 'object' ? `${a.name || 'Activity'}: at ${formatTo12Hour(a.time)}` : a}</li>`).join('') 
        : '<li>None recorded</li>'}
    </ul>

    <p><strong>Pain Logs:</strong></p>
    <ul>
    ${data.painLogs?.length 
        ? data.painLogs.map(p => `<li>${p.level || 'Unspecified'}: at ${formatTo12Hour(p.time)}</li>`).join('') 
        : '<li>None recorded</li>'}
    </ul>

    <p><strong>Mood Logs:</strong></p>
    <ul>
    ${data.moodLogs?.length 
        ? data.moodLogs.map(m => `<li>${m.zone || 'Unspecified'}: at ${formatTo12Hour(m.time)}</li>`).join('') 
        : '<li>None recorded</li>'}
    </ul>

    <p><strong>Behavior Logs:</strong></p>
    <ul>
    ${data.behaviorLogs?.length 
        ? data.behaviorLogs.map(b => `<li>${b.type || 'Unspecified'}: at ${formatTo12Hour(b.time)}</li>`).join('') 
        : '<li>None recorded</li>'}
    </ul>
  
    <p><strong>Day Summary:</strong> ${data.daySummary || 'N/A'}</p>
    <p style="margin-bottom: 4px;"><strong>Notes:</strong></p>
    <div style="white-space: pre-line; margin: 0; color: var(--text-2);">${(data.notes || 'No extra notes.').trim()}</div>

    <p><strong>Special Instructions:</strong> ${data.specialInstructions || 'None recorded.'}</p>
  `;

  modal.classList.remove("hidden");
}

// Close Modal Event Handler
document.getElementById("close-modal-btn")?.addEventListener("click", () => {
  document.getElementById("view-modal").classList.add("hidden");

  window.scrollTo({
    top: 0,
    behavior: "smooth" // Use "auto" if you want it to jump instantly
  });
});


// Initialize month input to current month (YYYY-MM)
if (analyticsMonthInput) {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    analyticsMonthInput.value = `${year}-${month}`;
}
  
// Event Listeners
closeAnalyticsBtn?.addEventListener("click", () => {
    analyticsModal.style.display = "none";
    analyticsModal.classList.add("hidden");
});
  
analyticsMonthInput?.addEventListener("change", () => {
    renderAnalyticsChart();
});

function setActiveTab(activeBtn) {
    [tabNewBtn, tabPastBtn, openAnalyticsBtn, openSettingsBtn].forEach(btn => {
        if (btn) {
            btn.style.backgroundColor = (btn === activeBtn) ? "var(--button)" : "var(--neutral)";
        }
    });
}

// --- SETTINGS ---
function getSectionOrder() {
  return Array.from(document.querySelectorAll("#log-form .log-section")).map(s => s.dataset.section);
}

// Put sections in the given order. Sections missing from a saved order (e.g. added in a
// later version) keep their default position relative to the section before them.
function applySectionOrder(order) {
  const saved = Array.isArray(order) ? order : [];
  const result = saved.filter((id, i) => DEFAULT_SECTION_ORDER.includes(id) && saved.indexOf(id) === i);
  DEFAULT_SECTION_ORDER.forEach((id, i) => {
    if (result.includes(id)) return;
    const prev = i > 0 ? result.indexOf(DEFAULT_SECTION_ORDER[i - 1]) : -1;
    result.splice(prev + 1, 0, id);
  });

  if (result.join() === getSectionOrder().join()) return;
  const form = document.getElementById("log-form");
  const end = document.getElementById("save-log-btn");
  result.forEach(id => form.insertBefore(form.querySelector(`.log-section[data-section="${id}"]`), end));
}

// Larger text on a narrow screen needs the wrapped layout. The cutoff is in "text widths",
// so it works out to about 366px at Medium and 440px at Large.
function updateCompactLayout() {
  const rootFontSize = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  // clientWidth, not innerWidth: phones report a larger innerWidth when content overflows
  document.documentElement.classList.toggle("compact", document.documentElement.clientWidth / rootFontSize < 22.9);
}
window.addEventListener("resize", updateCompactLayout);

function applySettings(settings) {
  appSettings = {
    textSize: TEXT_SIZE_SCALE[settings.textSize] ? settings.textSize : DEFAULT_SETTINGS.textSize,
    theme: THEMES.includes(settings.theme) ? settings.theme : DEFAULT_SETTINGS.theme,
    buttonColor: BUTTON_COLORS.includes(settings.buttonColor) ? settings.buttonColor : DEFAULT_SETTINGS.buttonColor,
    sectionOrder: Array.isArray(settings.sectionOrder) ? settings.sectionOrder : [],
    autoTimeSections: AUTO_TIME_SECTIONS.filter(section => Array.isArray(settings.autoTimeSections) && settings.autoTimeSections.includes(section)),
    fillTimesOnSave: settings.fillTimesOnSave === true
  };

  const root = document.documentElement;
  root.dataset.textSize = appSettings.textSize;
  root.dataset.theme = appSettings.theme;
  root.dataset.buttonColor = appSettings.buttonColor;
  updateCompactLayout();

  // Don't move sections while the user is in the middle of dragging them
  if (!document.body.classList.contains("reordering")) applySectionOrder(appSettings.sectionOrder);

  document.querySelectorAll(".setting-option[data-setting]").forEach(btn => {
    btn.setAttribute("aria-pressed", String(appSettings[btn.dataset.setting] === btn.dataset.value));
  });
  document.querySelectorAll(".setting-option[data-auto-time]").forEach(btn => {
    const section = btn.dataset.autoTime;
    btn.setAttribute("aria-pressed", String(section === "all"
      ? appSettings.autoTimeSections.length === AUTO_TIME_SECTIONS.length
      : appSettings.autoTimeSections.includes(section)));
  });
  document.getElementById("fill-times-on-save")?.setAttribute("aria-pressed", String(appSettings.fillTimesOnSave));

  const css = getComputedStyle(root);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", css.getPropertyValue("--accent").trim());

  // Charts are drawn on a canvas, so they need the colors and size passed in
  if (window.Chart) {
    Chart.defaults.color = css.getPropertyValue("--text-4").trim();
    Chart.defaults.borderColor = css.getPropertyValue("--border").trim();
    Chart.defaults.font.size = Math.round(12 * TEXT_SIZE_SCALE[appSettings.textSize]);
  }
}

function cacheSettings() {
  try {
    localStorage.setItem(SETTINGS_CACHE_KEY, JSON.stringify(appSettings));
  } catch (err) {
    console.warn("Could not cache display settings:", err);
  }
}

async function loadAppSettings(user) {
  try {
    const snap = await getDoc(doc(db, "users", user.uid, "logs", "app_settings"));
    if (currentUser?.uid !== user.uid) return; // signed out or switched accounts meanwhile
    applySettings(snap.exists() ? snap.data() : {});
    cacheSettings();
    if (allPastRecords.length) renderAnalyticsChart();
  } catch (err) {
    console.error("Error loading settings:", err);
  }
}

// Saves only the changed setting, so the others are never overwritten
async function saveAppSetting(change) {
  if (!currentUser) return false;
  applySettings({ ...appSettings, ...change });
  cacheSettings();
  try {
    await setDoc(doc(db, "users", currentUser.uid, "logs", "app_settings"), change, { merge: true });
    return true;
  } catch (err) {
    console.error("Error saving settings:", err);
    return false;
  }
}

function setSettingsStatus(message, isError = false) {
  const status = document.getElementById("settings-status");
  status.textContent = message;
  status.classList.toggle("error", isError);
}

function closeSettings() {
  if (settingsModal.classList.contains("hidden")) return;
  settingsModal.classList.add("hidden");
  setActiveTab(sectionPastRecords.classList.contains("hidden") ? tabNewBtn : tabPastBtn);
}

openSettingsBtn?.addEventListener("click", () => {
  setActiveTab(openSettingsBtn);
  setSettingsStatus("");
  settingsModal.classList.remove("hidden");
});
document.getElementById("close-settings-btn")?.addEventListener("click", closeSettings);
settingsModal?.addEventListener("click", (e) => {
  if (e.target === settingsModal) closeSettings();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeSettings();
});

async function saveSettingWithStatus(change) {
  setSettingsStatus("Saving...");
  const saved = await saveAppSetting(change);
  setSettingsStatus(saved ? "Saved to your account." : "Couldn't save to your account. Please try again.", !saved);
}

document.querySelectorAll(".setting-option[data-setting]").forEach(btn => {
  btn.addEventListener("click", () => saveSettingWithStatus({ [btn.dataset.setting]: btn.dataset.value }));
});
document.querySelectorAll(".setting-option[data-auto-time]").forEach(btn => {
  btn.addEventListener("click", () => {
    const section = btn.dataset.autoTime;
    const isOn = btn.getAttribute("aria-pressed") === "true";
    const others = appSettings.autoTimeSections.filter(other => other !== section);
    const sections = section === "all" ? (isOn ? [] : AUTO_TIME_SECTIONS) : isOn ? others : [...others, section];
    saveSettingWithStatus({ autoTimeSections: [...sections] });
  });
});
document.getElementById("fill-times-on-save")?.addEventListener("click", () =>
  saveSettingWithStatus({ fillTimesOnSave: !appSettings.fillTimesOnSave }));

// --- REORDER SECTIONS ---
let orderBeforeEdit = [];

document.querySelectorAll("#log-form .log-section").forEach(section => {
  const row = document.createElement("div");
  row.className = "reorder-row";
  const title = document.createElement("span");
  title.textContent = section.dataset.title;
  const handle = document.createElement("button");
  handle.type = "button";
  handle.className = "reorder-handle";
  handle.textContent = "☰";
  handle.setAttribute("aria-label", `Move ${section.dataset.title}`);
  row.append(title, handle);
  section.prepend(row);

  row.addEventListener("pointerdown", (e) => {
    // On touch screens only the handle drags, so swiping elsewhere still scrolls
    if (e.button !== 0 || (e.pointerType === "touch" && !handle.contains(e.target))) return;
    e.preventDefault();
    handle.focus({ preventScroll: true });
    startSectionDrag(section, e);
  });

  handle.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault();
    const other = adjacentSection(section, e.key === "ArrowUp" ? -1 : 1);
    if (!other) return;
    if (e.key === "ArrowUp") section.after(other);
    else section.before(other);
    section.scrollIntoView({ block: "nearest" });
  });
});

function adjacentSection(section, direction) {
  const other = direction < 0 ? section.previousElementSibling : section.nextElementSibling;
  return other?.classList.contains("log-section") ? other : null;
}

// The neighbours move around the dragged section, which itself stays put in the page,
// so the browser never loses track of the finger or mouse holding it.
function startSectionDrag(section, startEvent) {
  const pointerId = startEvent.pointerId;
  let pointerY = startEvent.clientY;
  let frame = null;
  section.classList.add("dragging");

  const reposition = () => {
    let other;
    while ((other = adjacentSection(section, -1))) {
      const box = other.getBoundingClientRect();
      if (pointerY >= box.top + box.height / 2) break;
      section.after(other);
    }
    while ((other = adjacentSection(section, 1))) {
      const box = other.getBoundingClientRect();
      if (pointerY <= box.top + box.height / 2) break;
      section.before(other);
    }
  };

  // Scroll while held near the top or bottom of the screen
  const tick = () => {
    const topEdge = document.getElementById("reorder-bar").getBoundingClientRect().bottom + 40;
    const bottomEdge = window.innerHeight - 60;
    if (pointerY < topEdge) window.scrollBy(0, -8);
    else if (pointerY > bottomEdge) window.scrollBy(0, 8);
    reposition();
    frame = requestAnimationFrame(tick);
  };

  const onMove = (e) => {
    if (e.pointerId !== pointerId) return;
    pointerY = e.clientY;
    reposition();
  };
  const onEnd = (e) => {
    if (e.pointerId !== pointerId) return;
    cancelAnimationFrame(frame);
    section.classList.remove("dragging");
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onEnd);
    window.removeEventListener("pointercancel", onEnd);
  };

  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onEnd);
  window.addEventListener("pointercancel", onEnd);
  frame = requestAnimationFrame(tick);
}

function endReorder() {
  document.body.classList.remove("reordering");
}

document.getElementById("start-reorder-btn")?.addEventListener("click", () => {
  closeSettings();
  tabNewBtn.click();
  orderBeforeEdit = getSectionOrder();
  document.body.classList.add("reordering");
  window.scrollTo(0, 0);
});

document.getElementById("cancel-order-btn")?.addEventListener("click", () => {
  endReorder();
  applySectionOrder(orderBeforeEdit);
  window.scrollTo(0, 0);
});

document.getElementById("save-order-btn")?.addEventListener("click", async () => {
  const sectionOrder = getSectionOrder();
  endReorder();
  window.scrollTo(0, 0);
  if (!(await saveAppSetting({ sectionOrder }))) {
    alert("Couldn't save the section order to your account. Please try again.");
  }
});

// New Entry Tab
tabNewBtn?.addEventListener("click", () => {
    setActiveTab(tabNewBtn);
    document.getElementById("section-new-entry")?.classList.remove("hidden");
    document.getElementById("section-past-records")?.classList.add("hidden");
});

// Past Records Tab
tabPastBtn?.addEventListener("click", () => {
    setActiveTab(tabPastBtn);
    document.getElementById("section-past-records")?.classList.remove("hidden");
    document.getElementById("section-new-entry")?.classList.add("hidden");
});

// Reset highlight back to the visible tab when modal closes
closeAnalyticsBtn?.addEventListener("click", () => {
    analyticsModal.style.display = "none";
    analyticsModal.classList.add("hidden");
    
    const isPastVisible = !document.getElementById("section-past-records")?.classList.contains("hidden");
    setActiveTab(isPastVisible ? tabPastBtn : tabNewBtn);
});

// Attach listeners to date inputs
document.getElementById("analytics-start-date")?.addEventListener("change", () => {
    window.activeCalendarMonth = null; // Reset to auto-select initial month
    useDatesInCorrelations();
    renderAnalyticsChart();
});
  
  document.getElementById("analytics-end-date")?.addEventListener("change", () => {
    window.activeCalendarMonth = null;
    useDatesInCorrelations();
    renderAnalyticsChart();
});

// Changing From / To while looking at correlations means those are the dates to compare
function useDatesInCorrelations() {
  if (document.getElementById("analytics-view-select")?.value === "correlations") correlationState.days = "range";
}

openAnalyticsBtn?.addEventListener("click", () => {
    setActiveTab(openAnalyticsBtn);
    
    const startDateInput = document.getElementById("analytics-start-date");
    const endDateInput = document.getElementById("analytics-end-date");
  
    if (startDateInput && endDateInput && (!startDateInput.value || !endDateInput.value)) {
      const now = new Date();
      const year = now.getFullYear();
      const month = String(now.getMonth() + 1).padStart(2, '0');
      startDateInput.value = `${year}-${month}-01`;
      const lastDay = new Date(year, now.getMonth() + 1, 0).getDate();
      endDateInput.value = `${year}-${month}-${String(lastDay).padStart(2, '0')}`;
    }
  
    analyticsModal.style.display = "flex";
    analyticsModal.classList.remove("hidden");
  
    setTimeout(() => {
      renderAnalyticsChart();
    }, 100);
});

const startDateInput = document.getElementById("analytics-start-date");
const endDateInput = document.getElementById("analytics-end-date");

document.querySelectorAll('input[type="date"]').forEach(input => {
    input.style.cursor = "pointer";
    input.addEventListener("pointerdown", function(e) {
      // Check if browser supports showPicker
      if (typeof this.showPicker === "function") {
        // Prevent double-triggering default focus behavior
        e.preventDefault(); 
        this.showPicker();
      }
    });
});

window.activeCalendarMonth = null;

// Previous / next month buttons for every analytics calendar
function stepCalendarMonth(delta) {
  const startInput = document.getElementById("analytics-start-date");
  const endInput = document.getElementById("analytics-end-date");
  if (!startInput || !endInput) return;

  const base = window.activeCalendarMonth || (startInput.value || "").slice(0, 7) || new Date().toISOString().slice(0, 7);
  const [y, m] = base.split("-").map(Number);
  if (!y || !m) return;

  const target = new Date(y, m - 1 + delta, 1);
  const tKey = `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, "0")}`;
  setCalendarMonth(tKey);
}

// Point the From/To range, calendar and average panel at the same month
function setCalendarMonth(tKey) {
  const startInput = document.getElementById("analytics-start-date");
  const endInput = document.getElementById("analytics-end-date");
  if (!startInput || !endInput) return;
  const [ty, tm] = tKey.split("-").map(Number);
  const tFirst = `${tKey}-01`;
  const tLast = `${tKey}-${String(new Date(ty, tm, 0).getDate()).padStart(2, "0")}`;

  const curStart = startInput.value;
  const curEnd = endInput.value;
  const singleMonth = curStart && curEnd && curStart.slice(0, 7) === curEnd.slice(0, 7);

  if (!curStart || !curEnd || singleMonth) {
    // Single-month range: move the whole range to the new month
    startInput.value = tFirst;
    endInput.value = tLast;
  } else {
    // Multi-month range: widen it only if the new month falls outside
    if (tFirst < curStart) startInput.value = tFirst;
    if (tLast > curEnd) endInput.value = tLast;
  }

  window.activeCalendarMonth = tKey;
  renderAnalyticsChart();
}

document.getElementById("calendar-prev-btn")?.addEventListener("click", () => stepCalendarMonth(-1));
document.getElementById("calendar-next-btn")?.addEventListener("click", () => stepCalendarMonth(1));

function renderPainCalendar(startDate, endDate, records) {
  const grid = document.getElementById("calendar-grid");
  const titleHeader = document.getElementById("calendar-title");
  const navContainer = document.getElementById("calendar-month-nav");
  if (!grid) return;
  grid.innerHTML = "";

  if (!startDate || !endDate) return;

  // Extract all "YYYY-MM" months in the chosen date range
  const monthsInRange = [];
  let curr = new Date(startDate + "T00:00:00");
  const last = new Date(endDate + "T00:00:00");

  while (curr <= last) {
    const yyyy = curr.getFullYear();
    const mm = String(curr.getMonth() + 1).padStart(2, "0");
    const key = `${yyyy}-${mm}`;
    if (!monthsInRange.includes(key)) {
      monthsInRange.push(key);
    }
    // Advance to 1st of next month
    curr.setMonth(curr.getMonth() + 1);
    curr.setDate(1);
  }

  // Preserve active month selection or fallback to initial month
  if (!window.activeCalendarMonth || !monthsInRange.includes(window.activeCalendarMonth)) {
    window.activeCalendarMonth = monthsInRange[0];
  }

  const [activeYearStr, activeMonthStr] = window.activeCalendarMonth.split("-");
  const activeYear = parseInt(activeYearStr, 10);
  const activeMonthIndex = parseInt(activeMonthStr, 10) - 1;

  // Render Month Selector Buttons
  if (navContainer) {
    navContainer.innerHTML = "";
    if (monthsInRange.length > 1) {
      monthsInRange.forEach(mKey => {
        const [yStr, mStr] = mKey.split("-");
        const mDate = new Date(parseInt(yStr, 10), parseInt(mStr, 10) - 1, 1);
        const btnLabel = mDate.toLocaleString("default", { month: "short", year: "numeric" });

        const btn = document.createElement("button");
        btn.type = "button";
        btn.innerText = btnLabel;
        btn.style.padding = "4px 10px";
        btn.style.fontSize = "0.8rem";
        btn.style.borderRadius = "4px";
        btn.style.border = "1px solid var(--border-strong)";
        btn.style.cursor = "pointer";

        if (mKey === window.activeCalendarMonth) {
          btn.style.backgroundColor = "var(--nav-button)";
          btn.style.color = "#ffffff";
          btn.style.fontWeight = "bold";
        } else {
          btn.style.backgroundColor = "var(--surface)";
          btn.style.color = "var(--text-2)";
        }

        btn.addEventListener("click", () => {
            window.activeCalendarMonth = mKey;
            renderAnalyticsChart();
        });

        navContainer.appendChild(btn);
      });
    }
  }

  // Update Dynamic Title
  if (titleHeader) {
    const monthName = new Date(activeYear, activeMonthIndex, 1).toLocaleString("default", { month: "long" });
    titleHeader.innerText = `${monthName} ${activeYear} Pain Calendar`;
  }

  // Filter logs for selected month
  const datePainMap = {};

  records.forEach(item => {
    const logData = item.data || item;
    const logDate = logData.date;
    
    if (!logDate || !logDate.startsWith(window.activeCalendarMonth)) return;

    const painLogs = logData.painLogs || [];
    painLogs.forEach(log => {
      const levelVal = typeof log === "string" ? log : (log.level || log.painLevel || log.value || "");
      const levelStr = String(levelVal).trim().toLowerCase();

      let rawTime = (typeof log === "object" && log !== null) ? (log.time || log.logTime || "") : "";
      if (!rawTime) rawTime = logData.time || "";

      let displayTime = rawTime;
      if (rawTime && rawTime.includes(":")) {
        const [h, m] = rawTime.split(":");
        let hours = parseInt(h, 10);
        const suffix = hours >= 12 ? "PM" : "AM";
        hours = hours % 12 || 12;
        displayTime = `${hours}:${m} ${suffix}`;
      }

      let color = null;
      let label = "";

      if (levelStr === "severe pain" || levelStr === "severe") {
        color = "#e74c3c";
        label = "Severe";
      } else if (levelStr === "medium pain" || levelStr === "medium") {
        color = "#e67e22";
        label = "Medium";
      } else if (levelStr === "minor pain" || levelStr === "minor") {
        color = "#f1c40f";
        label = "Minor";
      } else if (levelStr === "no pain" || levelStr === "no") {
        color = "#2ecc71";
        label = "No Pain";
      }

      if (color) {
        if (!datePainMap[logDate]) {
          datePainMap[logDate] = [];
        }
        datePainMap[logDate].push({ color, label, time: displayTime });
      }
    });
  });

  // Render Days Grid
  const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  dayNames.forEach(day => {
    const header = document.createElement("div");
    header.style.fontWeight = "bold";
    header.style.padding = "4px 0";
    header.innerText = day;
    grid.appendChild(header);
  });

  const firstDayIndex = new Date(activeYear, activeMonthIndex, 1).getDay();
  const totalDays = new Date(activeYear, activeMonthIndex + 1, 0).getDate();

  for (let i = 0; i < firstDayIndex; i++) {
    grid.appendChild(document.createElement("div"));
  }

  for (let d = 1; d <= totalDays; d++) {
    const dayStr = String(d).padStart(2, '0');
    const monthStrFormatted = String(activeMonthIndex + 1).padStart(2, '0');
    const fullDateKey = `${activeYear}-${monthStrFormatted}-${dayStr}`;
    const entries = datePainMap[fullDateKey] || [];

    const cell = document.createElement("div");
    cell.style.border = "1px solid var(--border)";
    cell.style.borderRadius = "4px";
    cell.style.padding = "4px 2px";
    cell.style.minHeight = "55px";
    cell.style.backgroundColor = "var(--surface)";
    cell.style.display = "flex";
    cell.style.flexDirection = "column";
    cell.style.alignItems = "center";

    const numSpan = document.createElement("span");
    numSpan.style.fontWeight = "bold";
    numSpan.style.fontSize = "0.8rem";
    numSpan.style.marginBottom = "3px";
    numSpan.innerText = d;
    cell.appendChild(numSpan);

    const badgeContainer = document.createElement("div");
    badgeContainer.style.display = "flex";
    badgeContainer.style.flexDirection = "column";
    badgeContainer.style.gap = "2px";
    badgeContainer.style.width = "100%";
    badgeContainer.style.alignItems = "center";

    entries.forEach(entry => {
      const badge = document.createElement("span");
      badge.style.backgroundColor = entry.color;
      badge.style.color = entry.color === "#f1c40f" ? "#333" : "#fff";
      badge.style.borderRadius = "3px";
      badge.style.padding = "1px 3px";
      badge.style.fontSize = "max(10px, 0.65rem)";
      badge.style.fontWeight = "600";
      badge.style.whiteSpace = "nowrap";
      badge.innerText = entry.time ? entry.time : entry.label;
      badge.title = `${entry.label}${entry.time ? ' at ' + entry.time : ''}`;
      badgeContainer.appendChild(badge);
    });

    cell.appendChild(badgeContainer);
    grid.appendChild(cell);
  }
}

document.getElementById("analytics-view-select")?.addEventListener("change", (e) => {
  window.activeAnalyticsTab = e.target.value;
  window.activeCalendarMonth = null; // Reset active month view on tab swap
  
  renderAnalyticsChart();
});

// ---------- Average daily intake panel ----------
const AVERAGE_VIEW_INFO = {
  formula: { label: "Formula Intake", unit: "scoops" },
  water: { label: "Water Intake", unit: "cups" },
  walk: { label: "Walking", unit: "minutes" },
  sleep: { label: "Sleep", unit: "hours" }
};

// Daily totals for a view across ALL records (ignores the From/To filter)
function getAllDailyTotals(view, records) {
  const by = {};
  records.forEach(item => {
    const d = item.data || item;
    const date = d.date;
    if (!date) return;

    if (view === "formula") {
      const entries = d.formulaHydration || d.formula || [];
      let total = 0;
      (Array.isArray(entries) ? entries : []).forEach(f => {
        const n = typeof f === "object" && f !== null ? parseFloat(f.amount || f.scoops || 0) : parseFloat(f || 0);
        total += isNaN(n) ? 0 : n;
      });
      if (total > 0) by[date] = (by[date] || 0) + total;
    } else if (view === "water") {
      const entries = d.warmWater || d.water || [];
      let total = 0;
      if (Array.isArray(entries)) {
        total = entries.reduce((sum, e) => {
          const v = typeof e === "object" && e !== null ? parseFloat(e.amount || e.cups || 1) : parseFloat(e);
          return sum + (isNaN(v) ? 1 : v);
        }, 0);
      } else {
        const p = parseFloat(entries);
        total = isNaN(p) ? 0 : p;
      }
      if (total > 0) by[date] = (by[date] || 0) + total;
    } else if (view === "walk") {
      const v = parseFloat(d.selfCare?.walkMinutes || 0);
      if (v > 0) by[date] = (by[date] || 0) + v;
    } else if (view === "sleep") {
      const v = parseFloat(d.selfCare?.sleepHours || 0);
      if (v > 0) by[date] = (by[date] || 0) + v;
    }
  });
  return by;
}

function isValidDateStr(str) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(str || "")) return false;
  const [y, m, d] = str.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

function formatAvgDate(str) {
  return new Date(str + "T00:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function renderAveragePanel(view, records) {
  const panel = document.getElementById("average-panel");
  const info = AVERAGE_VIEW_INFO[view];
  if (!panel || !info) return;

  const byDate = getAllDailyTotals(view, records);
  const dates = Object.keys(byDate).sort();

  window.avgState = window.avgState || { mode: "month", month: "", start: "", end: "" };
  const st = window.avgState;
  // Month mode follows the calendar's active month so everything stays in sync
  const now = new Date();
  st.month = window.activeCalendarMonth || st.month ||
    `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;

  panel.style.display = "block";
  panel.innerHTML = `
    <h4 style="margin: 0 0 10px 0; text-align: center;">Average Daily ${info.label}</h4>
    <div style="display: flex; justify-content: center; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 10px;">
      <select id="avg-mode" style="padding: 4px 8px; border: 1px solid var(--border-strong); border-radius: 4px;">
        <option value="month">Entire month</option>
        <option value="range">Date range</option>
      </select>
      <span id="avg-month-wrap"><input type="month" id="avg-month" style="padding: 4px 8px; border: 1px solid var(--border-strong); border-radius: 4px;" /></span>
      <span id="avg-range-wrap" style="display: none; align-items: center; gap: 6px;">
        <input type="date" id="avg-start" style="padding: 4px 8px; border: 1px solid var(--border-strong); border-radius: 4px;" />
        <span>to</span>
        <input type="date" id="avg-end" style="padding: 4px 8px; border: 1px solid var(--border-strong); border-radius: 4px;" />
      </span>
    </div>
    <div id="avg-result" style="text-align: center; font-size: 0.95rem;"></div>
  `;

  const modeEl = panel.querySelector("#avg-mode");
  const monthEl = panel.querySelector("#avg-month");
  const startEl = panel.querySelector("#avg-start");
  const endEl = panel.querySelector("#avg-end");
  const resultEl = panel.querySelector("#avg-result");
  const analyticsFrom = () => document.getElementById("analytics-start-date")?.value || "";
  const analyticsTo = () => document.getElementById("analytics-end-date")?.value || "";
  if (!st.start) st.start = analyticsFrom();
  if (!st.end) st.end = analyticsTo();
  modeEl.value = st.mode;
  monthEl.value = st.month;
  startEl.value = st.start;
  endEl.value = st.end;

  const showError = msg => { resultEl.innerHTML = `<span style="color: var(--danger-text);">${msg}</span>`; };

  const compute = () => {
    st.mode = modeEl.value;
    st.month = monthEl.value;
    st.start = startEl.value;
    st.end = endEl.value;
    panel.querySelector("#avg-month-wrap").style.display = st.mode === "month" ? "inline" : "none";
    panel.querySelector("#avg-range-wrap").style.display = st.mode === "range" ? "inline-flex" : "none";

    let s, e;
    const notes = [];

    if (st.mode === "month") {
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(st.month)) return showError("Please select a valid month.");
      const [y, m] = st.month.split("-").map(Number);
      s = `${st.month}-01`;
      e = `${st.month}-${String(new Date(y, m, 0).getDate()).padStart(2, "0")}`;
    } else {
      if (!isValidDateStr(st.start) || !isValidDateStr(st.end)) return showError("Please enter two valid dates.");
      s = st.start;
      e = st.end;
      if (s > e) { [s, e] = [e, s]; notes.push("End date was before start date, so they were swapped."); }
    }

    if (!dates.length) return showError("No logged data to average yet.");
    const first = dates[0];
    const last = dates[dates.length - 1];
    if (s < first) { s = first; notes.push(`Start adjusted to first entry (${formatAvgDate(first)}).`); }
    if (e > last) { e = last; notes.push(`End adjusted to last entry (${formatAvgDate(last)}).`); }
    if (s > e) return showError("No logged entries fall in that range.");

    const inRange = dates.filter(d => d >= s && d <= e);
    const total = inRange.reduce((sum, d) => sum + byDate[d], 0);
    // Count every calendar day in the range, including days with nothing recorded
    const dayCount = Math.round((new Date(e + "T00:00:00") - new Date(s + "T00:00:00")) / 86400000) + 1;
    const avg = Math.round((total / dayCount) * 100) / 100;

    resultEl.innerHTML = `
      <div style="font-size: 1.4rem; font-weight: bold; color: var(--heading);">${avg} ${info.unit}/day</div>
      <div style="color: var(--text-3); margin-top: 4px;">${formatAvgDate(s)} – ${formatAvgDate(e)} · averaged over ${dayCount} day${dayCount === 1 ? "" : "s"} (${inRange.length} with entries)</div>
      ${notes.map(n => `<div style="color: var(--text-5); font-size: 0.8rem; margin-top: 4px;">${n}</div>`).join("")}
    `;
  };

  // Choosing a month here moves the calendar and the overview chart too
  monthEl.addEventListener("change", () => {
    if (/^\d{4}-(0[1-9]|1[0-2])$/.test(monthEl.value)) setCalendarMonth(monthEl.value);
    else compute();
  });
  // Switching to "Date range" defaults to the From/To dates at the top of analytics
  modeEl.addEventListener("change", () => {
    if (modeEl.value === "range") {
      startEl.value = analyticsFrom();
      endEl.value = analyticsTo();
    }
  });
  [modeEl, startEl, endEl].forEach(el => {
    el.addEventListener("change", compute);
    el.addEventListener("input", compute);
  });
  compute();
}

// Searchable replacement UI for the analysis-view dropdown (the <select> stays as the source of truth)
function makeSelectSearchable(select, placeholder, extraStyle = "") {
  if (!select || select.dataset.searchable) return;
  select.dataset.searchable = "1";

  const wrap = document.createElement("div");
  wrap.style.cssText = "position: relative; width: 100%;";
  const input = document.createElement("input");
  input.type = "text";
  input.autocomplete = "off";
  input.placeholder = placeholder;
  if (select.getAttribute("aria-label")) input.setAttribute("aria-label", select.getAttribute("aria-label"));
  input.style.cssText = "width: 100%; box-sizing: border-box; padding: 8px 12px; border-radius: 20px; border: 1px solid var(--accent-strong); background: var(--surface); font-weight: bold; font-size: 0.95rem; color: var(--heading); margin: 0;" + extraStyle;
  const list = document.createElement("div");
  list.style.cssText = "display: none; position: absolute; left: 0; right: 0; top: 100%; margin-top: 4px; max-height: 70vh; overflow-y: auto; background: var(--surface); border: 1px solid var(--accent-strong); border-radius: 8px; z-index: 50; box-shadow: 0 4px 12px rgba(0,0,0,0.15);";

  select.style.display = "none";
  select.parentNode.insertBefore(wrap, select);
  wrap.append(input, list, select);

  const options = Array.from(select.options).map(o => ({ value: o.value, label: o.textContent.trim(), group: o.parentElement.label || "" }));
  let items = [];
  let highlighted = -1;
  let shown = [];

  const currentLabel = () => options.find(o => o.value === select.value)?.label || "";

  const render = (query) => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    shown = options.filter(o => words.every(w => `${o.label} ${o.group}`.toLowerCase().includes(w)));
    highlighted = shown.length ? 0 : -1;
    list.innerHTML = "";
    items = [];
    if (!shown.length) {
      const none = document.createElement("div");
      none.textContent = "No matches";
      none.style.cssText = "padding: 4px 12px; color: var(--text-5); font-size: 0.85rem;";
      list.appendChild(none);
      return;
    }
    shown.forEach((o, i) => {
      if (o.group && o.group !== shown[i - 1]?.group) {
        const heading = document.createElement("div");
        heading.textContent = o.group;
        heading.style.cssText = "margin-top: 4px; padding: 4px 12px; font-size: 0.8rem; font-weight: bold; color: var(--text-3); background: var(--surface-3);";
        heading.addEventListener("mousedown", ev => ev.preventDefault());
        list.appendChild(heading);
      }
      const item = document.createElement("div");
      item.textContent = o.label;
      item.dataset.index = i;
      item.style.cssText = "display: flex; justify-content: space-between; gap: 8px; padding: 3px 12px; cursor: pointer; font-size: 0.85rem; font-weight: bold; line-height: 1.3; color: var(--heading);";
      if (o.value === select.value) {
        const mark = document.createElement("span");
        mark.textContent = "✓";
        mark.setAttribute("aria-label", "selected");
        mark.style.color = "var(--link)";
        item.append(mark);
      }
      item.addEventListener("mousedown", (ev) => { ev.preventDefault(); choose(o); });
      item.addEventListener("mouseenter", () => { highlighted = i; paint(); });
      items.push(item);
      list.appendChild(item);
    });
    paint();
  };

  const paint = () => {
    items.forEach((el, i) => {
      el.style.background = i === highlighted ? "var(--hover)" : "var(--surface)";
    });
  };

  const open = (query = "") => { render(query); list.style.display = "block"; };
  const close = () => { list.style.display = "none"; input.value = currentLabel(); };

  const choose = (o) => {
    select.value = o.value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
    close();
    input.blur();
  };

  input.value = currentLabel();
  input.addEventListener("focus", () => { input.select(); open(""); });
  input.addEventListener("input", () => open(input.value));
  input.addEventListener("blur", close);
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (list.style.display === "none") open(input.value);
      if (!shown.length) return;
      highlighted = (highlighted + (e.key === "ArrowDown" ? 1 : -1) + shown.length) % shown.length;
      paint();
      items[highlighted]?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (shown[highlighted]) choose(shown[highlighted]);
    } else if (e.key === "Escape") {
      close();
      input.blur();
    }
  });
  return { refresh: () => { input.value = currentLabel(); } };
}
makeSelectSearchable(document.getElementById("analytics-view-select"), "Search analysis views...");

async function renderAnalyticsChart() {
  let startDate = document.getElementById("analytics-start-date")?.value;
  let endDate = document.getElementById("analytics-end-date")?.value;
  // A year that is still being typed (0002, 0020...) would mean drawing centuries of months
  if ((startDate && startDate < "1900") || (endDate && endDate < "1900")) return;
  if (startDate && endDate && startDate > endDate) [startDate, endDate] = [endDate, startDate];
  const renderId = ++analyticsRenderId;
  const canvas = document.getElementById("analyticsChart");
  const chartTitle = document.getElementById("chart-title");
  const foodListContainer = document.getElementById("calendar-food-list");
  if (!canvas) return;

  // Reset food log summary container on every view change
  if (foodListContainer) {
    foodListContainer.style.display = "none";
    foodListContainer.innerHTML = "";
  }

  const avgPanel = document.getElementById("average-panel");
  if (avgPanel) avgPanel.style.display = "none";
  document.getElementById("intro-compare")?.classList.add("hidden");
  document.getElementById("medicine-matches")?.classList.add("hidden");
  clearCorrelations();

  const titleCard = chartTitle?.closest(".card") || chartTitle?.parentElement;
  const canvasCard = canvas?.closest(".card") || canvas?.parentElement;

  const viewSelect = document.getElementById("analytics-view-select");
  const activeView = viewSelect ? viewSelect.value : (window.activeAnalyticsTab || "pain");
  const records = window.allRecords || allPastRecords || [];

  // The correlations view has its own controls and graphs, so the chart and calendar make room
  const calendarCard = document.getElementById("calendar-grid")?.parentElement;
  if (calendarCard) calendarCard.style.display = activeView === "correlations" ? "none" : "block";
  if (activeView === "correlations") {
    if (titleCard) titleCard.style.display = "none";
    renderCorrelations(records, startDate, endDate);
    return;
  }

  // Toggle chart container visibility based on active view
  const introMode = { food: "food", foods: "food", enzyme: "enzyme", medicine: "medicine" }[activeView];
  if (introMode) {
    if (titleCard) titleCard.style.display = "none";
    if (canvasCard) canvasCard.style.display = "none";
    if (foodListContainer) foodListContainer.style.display = "block";
    
    await renderFirstFoodCalendar(startDate, endDate, records, introMode);
    return; // Safely exits so no chart logic runs
  } else {
    if (titleCard) titleCard.style.display = "block";
    if (canvasCard) canvasCard.style.display = "block";
    if (canvas) canvas.style.display = "block";
  }

  // Re-render shared month navigation
  renderMonthNavigation(startDate, endDate);

  // --- PAIN VIEW ---
  if (activeView === "pain") {
    if (chartTitle) chartTitle.innerText = "Days Experienced per Pain Level";

    const painCounts = { "No Pain": 0, "Minor Pain": 0, "Medium Pain": 0, "Severe Pain": 0 };

    records.forEach(item => {
      const logData = item.data || item;
      if (!logData.date) return;
      if (startDate && logData.date < startDate) return;
      if (endDate && logData.date > endDate) return;

      (logData.painLogs || []).forEach(log => {
        const val = String(typeof log === "string" ? log : log.level || log.painLevel || "").toLowerCase();
        if (val.includes("severe")) painCounts["Severe Pain"]++;
        else if (val.includes("medium")) painCounts["Medium Pain"]++;
        else if (val.includes("minor")) painCounts["Minor Pain"]++;
        else if (val.includes("no")) painCounts["No Pain"]++;
      });
    });

    drawChart(
      canvas, 
      ["No Pain", "Minor Pain", "Medium Pain", "Severe Pain"], 
      [painCounts["No Pain"], painCounts["Minor Pain"], painCounts["Medium Pain"], painCounts["Severe Pain"]], 
      ["#2ecc71", "#f1c40f", "#e67e22", "#e74c3c"],
      "Days"
    );
    renderPainCalendar(startDate, endDate, records);

  // --- BOWEL MOVEMENTS VIEW ---
  } else if (activeView === "bm") {
    if (chartTitle) chartTitle.innerText = "Bowel Movements by Type";

    const typeCounts = {};
    const loggedDatesWithBM = new Set();

    records.forEach(item => {
      const logData = item.data || item;
      if (!logData.date) return;
      if (startDate && logData.date < startDate) return;
      if (endDate && logData.date > endDate) return;

      (logData.bowelMovements || []).forEach(bm => {
        if (!bm.type || bm.type === "No BM") return;

        const label = `Type ${bm.type}`;
        typeCounts[label] = (typeCounts[label] || 0) + 1;
        loggedDatesWithBM.add(logData.date);
      });
    });

    if (startDate && endDate) {
      let current = new Date(startDate + "T00:00:00");
      const last = new Date(endDate + "T00:00:00");
      let noBmCount = 0;

      while (current <= last) {
        const yyyy = current.getFullYear();
        const mm = String(current.getMonth() + 1).padStart(2, "0");
        const dd = String(current.getDate()).padStart(2, "0");
        const dateKey = `${yyyy}-${mm}-${dd}`;

        if (!loggedDatesWithBM.has(dateKey)) {
          noBmCount++;
        }
        current.setDate(current.getDate() + 1);
      }

      if (noBmCount > 0) {
        typeCounts["No BM"] = noBmCount;
      }
    }

    const sortedKeys = Object.keys(typeCounts).sort((a, b) => {
      if (a === "No BM") return -1;
      if (b === "No BM") return 1;
      const numA = parseInt(a.replace("Type ", ""), 10);
      const numB = parseInt(b.replace("Type ", ""), 10);
      return numA - numB;
    });

    const labels = sortedKeys.length ? sortedKeys : ["No Logged Types"];
    const data = sortedKeys.length ? sortedKeys.map(k => typeCounts[k]) : [0];
    
    const barColors = sortedKeys.length 
      ? sortedKeys.map(k => {
          if (k === "No BM") return BM_TYPE_COLORS["No BM"] || "#000000";
          const typeNum = parseInt(k.replace("Type ", ""), 10);
          return BM_TYPE_COLORS[typeNum] || "#8e44ad";
        })
      : ["#bdc3c7"];

    drawChart(canvas, labels, data, barColors, "Days");
    renderBMCalendar(startDate, endDate, records);

  // --- FORMULA VIEW ---
  } else if (activeView === "formula") {
    if (chartTitle) chartTitle.innerText = "Formula Intake Overview";

    const formulaGoal = await getGoal("formula");
    if (renderId !== analyticsRenderId) return;
  
    const formulaByDate = {};
    records.forEach(item => {
      const logData = item.data || item;
      if (!logData.date) return;
      if (startDate && logData.date < startDate) return;
      if (endDate && logData.date > endDate) return;
  
      const formulaEntries = logData.formulaHydration || logData.formula || [];
      
      let entryTotal = 0;
      formulaEntries.forEach(f => {
        const scoops = typeof f === "object" ? parseFloat(f.amount || f.scoops || 0) : parseFloat(f || 0);
        entryTotal += isNaN(scoops) ? 0 : scoops;
      });
  
      if (entryTotal > 0) {
        formulaByDate[logData.date] = (formulaByDate[logData.date] || 0) + entryTotal;
      }
    });
  
    const dates = Object.keys(formulaByDate).sort();
    const labels = dates.length ? dates : ["No Data"];
    const data = dates.length ? dates.map(d => formulaByDate[d]) : [0];
  
    drawScatterChart(canvas, labels, data, "#f1c40f", "Formula Scoops", "Total Scoops", "Date", formulaGoal, "Scoops", 10);
    renderFormulaCalendar(startDate, endDate, records);
    renderAveragePanel("formula", records);

  // --- WATER VIEW ---
  } else if (activeView === "water") {
    if (chartTitle) chartTitle.innerText = "Water Cups Intake Overview";

    const waterGoal = await getGoal("water");
    if (renderId !== analyticsRenderId) return;
  
    const waterByDate = {};
    records.forEach(item => {
      const logData = item.data || item;
      const logDate = logData.date;
      if (!logDate) return;
  
      if (startDate && logDate < startDate) return;
      if (endDate && logDate > endDate) return;
  
      const waterEntries = logData.warmWater || logData.water || [];
      
      let totalCups = 0;
      if (Array.isArray(waterEntries)) {
        totalCups = waterEntries.reduce((sum, entry) => {
          const val = typeof entry === "object" ? parseFloat(entry.amount || entry.cups || 1) : parseFloat(entry);
          return sum + (isNaN(val) ? 1 : val);
        }, 0);
      } else {
        const parsed = parseFloat(waterEntries);
        totalCups = isNaN(parsed) ? 0 : parsed;
      }
  
      if (totalCups > 0) {
        waterByDate[logDate] = (waterByDate[logDate] || 0) + totalCups;
      }
    });
  
    const dates = Object.keys(waterByDate).sort();
    const labels = dates.length ? dates : ["No Data"];
    const data = dates.length ? dates.map(d => waterByDate[d]) : [0];
  
    drawScatterChart(canvas, labels, data, "#1abc9c", "Cups of Water", "Cups of Water", "Date", waterGoal, "Cups", 1);
    renderWaterCalendar(startDate, endDate, records);
    renderAveragePanel("water", records);

  // --- WALK / STEPS VIEW ---
  } else if (activeView === "walk" || activeView === "steps") {
    if (chartTitle) chartTitle.innerText = "Daily Walk Duration";

    // 1. Fetch walk goal
    const walkGoal = await getGoal("walk");
    if (renderId !== analyticsRenderId) return;
    
    // 2. Update input field if present on page
    const walkInput = document.getElementById("walk-goal-input");
    if (walkInput) walkInput.value = walkGoal;

    const walkByDate = {};
    records.forEach(item => {
      const logData = item.data || item;
      const logDate = logData.date;
      if (!logDate) return;
      if (startDate && logDate < startDate) return;
      if (endDate && logDate > endDate) return;

      const walkMins = parseFloat(logData.selfCare?.walkMinutes || 0);
      if (walkMins > 0) walkByDate[logDate] = (walkByDate[logDate] || 0) + walkMins;
    });

    const dates = Object.keys(walkByDate).sort();
    const labels = dates.length ? dates : ["No Data"];
    const data = dates.length ? dates.map(d => walkByDate[d]) : [0];

    // Ensure walkGoal is passed as the 8th argument
    drawScatterChart(canvas, labels, data, "#e67e22", "Walk Duration", "Minutes", "Date", walkGoal, "Minutes", 10);
    renderWalkCalendar(startDate, endDate, records);
    renderAveragePanel("walk", records);

  // --- SLEEP VIEW ---
  } else if (activeView === "sleep") {
    if (chartTitle) chartTitle.innerText = "Daily Sleep Duration";

    // 1. Fetch sleep goal
    const sleepGoal = await getGoal("sleep");
    if (renderId !== analyticsRenderId) return;
    
    // 2. Update input field if present on page
    const sleepInput = document.getElementById("sleep-goal-input");
    if (sleepInput) sleepInput.value = sleepGoal;

    const sleepByDate = {};
    records.forEach(item => {
      const logData = item.data || item;
      const logDate = logData.date;
      if (!logDate) return;
      if (startDate && logDate < startDate) return;
      if (endDate && logDate > endDate) return;

      const sleepHrs = parseFloat(logData.selfCare?.sleepHours || 0);
      if (sleepHrs > 0) sleepByDate[logDate] = (sleepByDate[logDate] || 0) + sleepHrs;
    });

    const dates = Object.keys(sleepByDate).sort();
    const labels = dates.length ? dates : ["No Data"];
    const data = dates.length ? dates.map(d => sleepByDate[d]) : [0];

    // Ensure sleepGoal is passed as the 8th argument
    drawScatterChart(canvas, labels, data, "#9b59b6", "Sleep Duration", "Hours", "Date", sleepGoal, "Hours", 2);
    renderSleepCalendar(startDate, endDate, records);
    renderAveragePanel("sleep", records);

  // --- SOLID FOOD DAYS VIEW ---
  } else if (activeView === "solid") {
    const solidDays = getSolidFoodDays(records);
    const allDates = records.map(r => (r.data || r).date).filter(Boolean).sort();

    let ate = 0;
    let didNot = 0;
    if (allDates.length) {
      let s = startDate && startDate > allDates[0] ? startDate : allDates[0];
      let e = endDate && endDate < allDates[allDates.length - 1] ? endDate : allDates[allDates.length - 1];
      const cur = new Date(s + "T00:00:00");
      const end = new Date(e + "T00:00:00");
      while (cur <= end) {
        const key = `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, "0")}-${String(cur.getDate()).padStart(2, "0")}`;
        if (solidDays.has(key)) ate++; else didNot++;
        cur.setDate(cur.getDate() + 1);
      }
    }

    if (chartTitle) {
      chartTitle.innerText = `Solid Food Days: ${ate} ate / ${didNot} did not (${ate + didNot} days)`;
    }
    drawChart(canvas, ["Ate Solid Food", "No Solid Food"], [ate, didNot], ["#2ecc71", "#bdc3c7"], "Days");
    renderSolidFoodCalendar(solidDays);

  // --- MOOD VIEW ---
  } else if (activeView === "mood") {
    if (chartTitle) chartTitle.innerText = "Mood Logs Breakdown";

    const moodCounts = {
      "Blue Zone": 0,
      "Green Zone": 0,
      "Yellow Zone": 0,
      "Red Zone": 0
    };

    records.forEach(item => {
      const logData = item.data || item;
      if (!logData.date) return;
      if (startDate && logData.date < startDate) return;
      if (endDate && logData.date > endDate) return;

      const moods = logData.moodLogs || logData.moods || logData.mood || [];
      const moodList = Array.isArray(moods) ? moods : [moods];

      moodList.forEach(m => {
        if (!m) return;
        
        const zoneVal = typeof m === "object" ? (m.zone || m.label || m.type || "") : String(m);
        const cleanVal = zoneVal.trim();

        if (cleanVal && moodCounts.hasOwnProperty(cleanVal)) {
          moodCounts[cleanVal]++;
        } else if (cleanVal) {
          moodCounts[cleanVal] = (moodCounts[cleanVal] || 0) + 1;
        }
      });
    });

    const labels = ["Blue Zone", "Green Zone", "Yellow Zone", "Red Zone"];
    const chartData = labels.map(l => moodCounts[l]);
    const chartColors = ["#3498db", "#2ecc71", "#f1c40f", "#e74c3c"];

    drawChart(canvas, labels, chartData, chartColors, "Days");
    renderMoodCalendar(startDate, endDate, records);

  // --- BEHAVIOR VIEW ---
  } else if (activeView === "behavior") {
    if (chartTitle) chartTitle.innerText = "Logged Behaviors Frequency";

    const behaviorCounts = {};

    records.forEach(item => {
      const logData = item.data || item;
      if (!logData.date) return;
      if (startDate && logData.date < startDate) return;
      if (endDate && logData.date > endDate) return;

      const behaviors = logData.behaviorLogs || logData.behaviors || logData.behavior || [];
      const bList = Array.isArray(behaviors) ? behaviors : [behaviors];

      bList.forEach(b => {
        const val = typeof b === "object" ? (b.name || b.type || b.label || b.behavior || "") : String(b);
        if (val.trim()) {
          const key = val.charAt(0).toUpperCase() + val.slice(1);
          behaviorCounts[key] = (behaviorCounts[key] || 0) + 1;
        }
      });
    });

    const palette = ["#e67e22", "#e74c3c", "#1abc9c", "#34495e", "#9b59b6", "#3498db", "#f1c40f"];
    const labels = Object.keys(behaviorCounts).sort();
    
    const colorMap = {};
    labels.forEach((label, idx) => {
      colorMap[label] = palette[idx % palette.length];
    });

    const chartLabels = labels.length ? labels : ["No Behavior Data"];
    const chartData = labels.length ? labels.map(l => behaviorCounts[l]) : [0];
    const chartColors = labels.length ? labels.map(l => colorMap[l]) : ["#e67e22"];

    drawChart(canvas, chartLabels, chartData, chartColors, "Days");
    renderBehaviorCalendar(startDate, endDate, records, colorMap);

  // --- DAY SUMMARY VIEW ---
  } else if (activeView === "summary") {
    if (chartTitle) chartTitle.innerText = "Day Summary Rating Frequency";

    const summaryCounts = {
      "Very Good": 0,
      "Good": 0,
      "OK": 0,
      "Difficult": 0,
      "Very Difficult": 0
    };

    records.forEach(item => {
      const logData = item.data || item;
      if (!logData.date) return;
      if (startDate && logData.date < startDate) return;
      if (endDate && logData.date > endDate) return;

      const val = String(logData.daySummaryStatus || logData.daySummary || logData.summary || "").toLowerCase();

      if (val.includes("very good")) summaryCounts["Very Good"]++;
      else if (val.includes("very difficult")) summaryCounts["Very Difficult"]++;
      else if (val.includes("good")) summaryCounts["Good"]++;
      else if (val.includes("ok")) summaryCounts["OK"]++;
      else if (val.includes("difficult")) summaryCounts["Difficult"]++;
    });

    drawChart(
      canvas,
      ["Very Good", "Good", "OK", "Difficult", "Very Difficult"],
      [
        summaryCounts["Very Good"],
        summaryCounts["Good"],
        summaryCounts["OK"],
        summaryCounts["Difficult"],
        summaryCounts["Very Difficult"]
      ],
      ["#2ecc71", "#3498db", "#f1c40f", "#e67e22", "#e74c3c"],
      "Days"
    );

    renderSummaryCalendar(startDate, endDate, records);
  }
}

  
function drawChart(canvas, labels, data, barColors, yLabel = "Days") {
  if (!canvas) return;

  // Destroy old instance if stored
  const existingChart = Chart.getChart(canvas);
  if (existingChart) {
    existingChart.destroy();
  }

  const ctx = canvas.getContext("2d");
  canvas.chartInstance = new Chart(ctx, {
    type: "bar",
    data: {
      labels: labels,
      datasets: [{
        data: data,
        backgroundColor: barColors,
        borderColor: getComputedStyle(document.documentElement).getPropertyValue("--chart-outline").trim() || "transparent",
        borderWidth: 1
      }]
    },
    options: {
      responsive: true,
      plugins: {
        legend: { display: false }
      },
      scales: {
        y: {
          beginAtZero: true,
          ticks: { precision: 0 },
          title: {
            display: true,
            text: yLabel,
            font: { weight: "bold" }
          }
        }
      }
    }
  });
}

function drawScatterChart(canvas, labels, data, color, datasetLabel, yLabel = "Value", xLabel = "Date", targetGoal = null, unit = "Units", stepSize = null) {
  if (!canvas) return;

  const existingChart = Chart.getChart(canvas);
  if (existingChart) {
    existingChart.destroy();
  }

  // 1. Extract raw numerical values
  const numericValues = data.map(d => (typeof d === 'object' && d !== null) ? d.y : Number(d)).filter(v => !isNaN(v));
  
  // 2. Find maximum value between actual data points and target goal
  const goalNum = (targetGoal !== null && !isNaN(targetGoal)) ? Number(targetGoal) : null;
  const highestVal = Math.max(...numericValues, goalNum || 0);

  // 3. Compute dynamic upper limit aligned to stepSize
  let calculatedMax = undefined;
  if (stepSize && stepSize > 0) {
    const padSteps = unit === "Scoops" ? 2 : 1; 
    const rawMax = highestVal + (stepSize * padSteps);
    calculatedMax = Math.ceil(rawMax / stepSize) * stepSize; 
  }

  // Bar dataset
  const datasets = [{
    type: "bar",
    label: datasetLabel,
    data: data,
    borderColor: color,
    backgroundColor: color,
    borderRadius: 4,
    barThickness: 28,
    maxBarThickness: 32
  }];

  // Goal Legend Indicator (dummy dataset purely for displaying the legend entry)
  if (goalNum !== null) {
    datasets.push({
      type: "line",
      label: `Goal (${goalNum} ${unit})`,
      data: [], // Empty data so it doesn't break rendering
      borderColor: "#e74c3c",
      backgroundColor: "#e74c3c",
      borderDash: [6, 6],
      pointRadius: 0
    });
  }

  // Custom Plugin to render the goal line cleanly on the canvas
  const goalLinePlugin = {
    id: "goalLinePlugin",
    afterDraw(chart) {
      if (goalNum === null) return;

      const { ctx, chartArea: { left, right }, scales: { y } } = chart;
      const yPixel = y.getPixelForValue(goalNum);

      // Don't draw if pixel value is out of bounds
      if (yPixel < chart.chartArea.top || yPixel > chart.chartArea.bottom) return;

      ctx.save();
      ctx.beginPath();
      ctx.setLineDash([6, 6]);
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#e74c3c";
      ctx.moveTo(left, yPixel);
      ctx.lineTo(right, yPixel);
      ctx.stroke();
      ctx.restore();
    }
  };

  const ctx = canvas.getContext("2d");
  new Chart(ctx, {
    type: "bar",
    data: {
      labels: labels,
      datasets: datasets
    },
    plugins: [goalLinePlugin],
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          display: true,
          position: "top"
        }
      },
      scales: {
        y: {
          beginAtZero: true,
          max: calculatedMax,
          ticks: {
            precision: 0,
            stepSize: stepSize || undefined,
            autoSkip: false,
            maxTicksLimit: 100
          },
          title: {
            display: true,
            text: yLabel,
            font: { weight: "bold" }
          }
        },
        x: {
          title: {
            display: true,
            text: xLabel,
            font: { weight: "bold" }
          }
        }
      }
    }
  });
}

function renderBMCalendar(startDate, endDate, records) {
  const grid = document.getElementById("calendar-grid");
  const titleHeader = document.getElementById("calendar-title");
  const navContainer = document.getElementById("calendar-month-nav");
  if (!grid) return;
  grid.innerHTML = "";

  if (!startDate || !endDate) return;

  const monthsInRange = [];
  let curr = new Date(startDate + "T00:00:00");
  const last = new Date(endDate + "T00:00:00");
  while (curr <= last) {
    const yyyy = curr.getFullYear();
    const mm = String(curr.getMonth() + 1).padStart(2, "0");
    const key = `${yyyy}-${mm}`;
    if (!monthsInRange.includes(key)) monthsInRange.push(key);
    curr.setMonth(curr.getMonth() + 1);
    curr.setDate(1);
  }

  if (!window.activeCalendarMonth || !monthsInRange.includes(window.activeCalendarMonth)) {
    window.activeCalendarMonth = monthsInRange[0];
  }

  const [activeYearStr, activeMonthStr] = window.activeCalendarMonth.split("-");
  const activeYear = parseInt(activeYearStr, 10);
  const activeMonthIndex = parseInt(activeMonthStr, 10) - 1;

  if (navContainer) {
    navContainer.innerHTML = "";
    if (monthsInRange.length > 1) {
      monthsInRange.forEach(mKey => {
        const [yStr, mStr] = mKey.split("-");
        const mDate = new Date(parseInt(yStr, 10), parseInt(mStr, 10) - 1, 1);
        const btnLabel = mDate.toLocaleString("default", { month: "short", year: "numeric" });
        
        const btn = document.createElement("button");
        btn.type = "button";
        btn.innerText = btnLabel;
        btn.style.cssText = `padding: 4px 10px; font-size: 0.8rem; border-radius: 4px; border: 1px solid var(--border-strong); cursor: pointer; background-color: ${mKey === window.activeCalendarMonth ? '#8e44ad' : 'var(--surface)'}; color: ${mKey === window.activeCalendarMonth ? '#ffffff' : 'var(--text-2)'}; font-weight: ${mKey === window.activeCalendarMonth ? 'bold' : 'normal'};`;

        btn.addEventListener("click", () => {
          window.activeCalendarMonth = mKey;
          renderAnalyticsChart();
        });

        navContainer.appendChild(btn);
      });
    }
  }

  if (titleHeader) {
    const monthName = new Date(activeYear, activeMonthIndex, 1).toLocaleString("default", { month: "long" });
    titleHeader.innerText = `${monthName} ${activeYear} BM Calendar`;
  }

  // Map valid BM records for active month
  const bmMap = {};
  records.forEach(item => {
    const logData = item.data || item;
    const logDate = logData.date;
    if (!logDate || !logDate.startsWith(window.activeCalendarMonth)) return;

    (logData.bowelMovements || []).forEach(bm => {
      if (!bm.type || bm.type === "No BM") return;

      if (!bmMap[logDate]) bmMap[logDate] = [];
      bmMap[logDate].push({
          time: bm.time ? formatTo12Hour(bm.time) : "",
          type: bm.type,
          amount: bm.amount || bm.size || "", 
          color: bm.color || ""            
      });
    });
  });

  const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  dayNames.forEach(day => {
    const header = document.createElement("div");
    header.style.fontWeight = "bold";
    header.innerText = day;
    grid.appendChild(header);
  });

  const firstDayIndex = new Date(activeYear, activeMonthIndex, 1).getDay();
  const totalDays = new Date(activeYear, activeMonthIndex + 1, 0).getDate();

  for (let i = 0; i < firstDayIndex; i++) {
    grid.appendChild(document.createElement("div"));
  }

  for (let d = 1; d <= totalDays; d++) {
    const monthStrFormatted = String(activeMonthIndex + 1).padStart(2, '0');
    const dayStrFormatted = String(d).padStart(2, '0');
    const fullDateKey = `${activeYear}-${monthStrFormatted}-${dayStrFormatted}`;
    const entries = bmMap[fullDateKey] || [];

    const cell = document.createElement("div");
    cell.style.cssText = "border: 1px solid var(--border); border-radius: 4px; padding: 4px 2px; min-height: 3.4375rem; background-color: var(--surface); display: flex; flex-direction: column; align-items: center;";

    const numSpan = document.createElement("span");
    numSpan.style.cssText = "font-weight: bold; font-size: 0.8rem; margin-bottom: 3px;";
    numSpan.innerText = d;
    cell.appendChild(numSpan);

    const container = document.createElement("div");
    container.style.cssText = "display: flex; flex-direction: column; gap: 2px; width: 100%; align-items: center;";

    // IF NO ENTRIES: Render a "No BM" badge
    if (entries.length === 0) {
      const noBmBadge = document.createElement("span");
      const noBmColor = BM_TYPE_COLORS["No BM"] || "#7f8c8d";
      
      noBmBadge.style.cssText = `background-color: ${noBmColor}; color: #fff; border-radius: 3px; padding: 1px 3px; font-size: max(10px, 0.65rem); font-weight: 600; white-space: nowrap;`;
      noBmBadge.innerText = "No BM";
      noBmBadge.title = "No Bowel Movements recorded for this day";
      container.appendChild(noBmBadge);
    } else {
      // IF ENTRIES EXIST: Render standard type badges
      entries.forEach(entry => {
        const badge = document.createElement("span");
        const typeNum = parseInt(entry.type, 10);
        const typeColor = BM_TYPE_COLORS[typeNum] || "#8e44ad";
        
        badge.style.cssText = `background-color: ${typeColor}; color: ${typeColor === "#f1c40f" ? "#333" : "#fff"}; border-radius: 3px; padding: 1px 3px; font-size: max(10px, 0.65rem); font-weight: 600; white-space: nowrap; cursor: pointer;`;
        
        // Displays "Type X" by default, or "Type X (Time)" if time is logged
        badge.innerText = `Type ${entry.type}`;
      
        // Hover tooltip shows full details
        let tooltipText = `Type: ${entry.type}${entry.time ? ` at ${entry.time}` : ''}`;
        if (entry.amount) tooltipText += `\nAmount: ${entry.amount.toUpperCase()}`;
        if (entry.color) tooltipText += `\nColor: ${entry.color}`;
      
        badge.title = tooltipText;
        container.appendChild(badge);
      });
    }

    cell.appendChild(container);
    grid.appendChild(cell);
  }
}

function calculateWaterCups(waterEntries) {
  if (Array.isArray(waterEntries)) {
    return waterEntries.reduce((sum, entry) => {
      if (typeof entry === "object" && entry !== null) {
        return sum + (parseFloat(entry.amount || entry.cups || entry.value || 1) || 0);
      }
      return sum + (parseFloat(entry) || 1);
    }, 0);
  }
  return parseFloat(waterEntries) || 0;
}

function createFoodRowElement(name, unit = "", amount = "", isChecked = false, isHighlighted = false) {
  const row = document.createElement("div");
  row.className = "food-row" + (isHighlighted ? " new-food-highlight" : "");

  [name, unit, amount] = escapeHtml([name, unit, amount]);
  const id = `food-${name.toLowerCase().replace(/\s+/g, "-")}`;

  row.innerHTML = `
    <input type="checkbox" id="${id}" name="food-check" value="${name}" ${isChecked ? "checked" : ""}>
    <label for="${id}">${name}</label>
    <div class="amount-wrapper">
      <input type="number" step="any" name="food-amount" placeholder="0" value="${amount}">
      <span class="unit-label">${unit}</span>
    </div>
  `;

  return row;
}

// Helper to save array of custom foods directly to Firestore
async function saveCustomFoodsToFirebase(customFoodsList) {
  const user = auth.currentUser;
  if (!user) return;

  try {
    const foodDocRef = doc(db, "users", user.uid, "logs", "food_settings");
    await setDoc(foodDocRef, { customFoods: customFoodsList }, { merge: true });
  } catch (err) {
    console.error("Error saving custom foods to Firebase:", err);
  }
}

// Helper to fetch current array of custom foods from Firestore (null if it couldn't be read)
async function getStoredCustomFoods() {
  const user = currentUser || auth.currentUser;
  if (!user) return [];

  try {
    const docRef = doc(db, "users", user.uid, "logs", "food_settings");
    const docSnap = await getDoc(docRef);
    if (docSnap.exists() && Array.isArray(docSnap.data().customFoods)) {
      return docSnap.data().customFoods;
    }
  } catch (err) {
    console.error("Error loading custom foods from Firebase:", err);
    return null;
  }
  return [];
}

// Foods that are part of the page itself, not added by an account
const BUILT_IN_FOODS = new Set(
  Array.from(document.querySelectorAll('#foods-grid input[name="food-check"]')).map(input => input.value.toLowerCase())
);

function clearCustomFoodsAndEnzymes() {
  document.querySelectorAll("#foods-grid .food-row").forEach(row => {
    row.classList.remove("new-food-highlight");
    if (!BUILT_IN_FOODS.has(row.querySelector('input[name="food-check"]').value.toLowerCase())) row.remove();
  });
  document.getElementById("custom-enzymes-grid")?.replaceChildren();
}

// The saved list has to be read before it can be added to. If that fails, change nothing:
// saving a list we couldn't read would wipe out what is already there.
function warnListUnavailable() {
  alert("Couldn't reach your account, so nothing was changed. Please check your connection and try again.");
}

// Load custom foods into DOM
export async function loadUserCustomFoods() {
  const foodsContainer = document.getElementById("foods-grid");
  if (!foodsContainer) return;

  const user = currentUser;
  const customFoods = (await getStoredCustomFoods()) || [];
  if (currentUser !== user) return; // signed out or switched accounts meanwhile

  customFoods.forEach(food => {
    // Find matching checkbox (works for both static HTML and custom rows)
    const existingInput = Array.from(foodsContainer.querySelectorAll('input[type="checkbox"]')).find(
      input => input.value.toLowerCase().trim() === food.name.toLowerCase().trim()
    );

    if (existingInput) {
      // Sync highlight class onto existing standard/custom DOM element
      const row = existingInput.closest(".food-row");
      if (row) {
        row.classList.toggle("new-food-highlight", !!food.isHighlighted);
      }
    } else {
      // Create new custom food row if it doesn't exist in HTML yet
      const row = createFoodRowElement(food.name, food.unit || "", "", false, food.isHighlighted);
      foodsContainer.appendChild(row);
    }
  });
}

// ---------- Custom Enzymes ----------
function enzymeKey(name) {
  const cleaned = name.toLowerCase().trim();
  // Names with no English letters or digits (e.g. Chinese) keep their own letters
  return "custom_" + (cleaned.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") ||
    cleaned.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, ""));
}

function createCustomEnzymeRow(name) {
  const key = enzymeKey(name);
  const row = document.createElement("div");
  row.className = "enzyme-row new-food-highlight";
  row.dataset.enzymeKey = key;
  row.dataset.enzymeName = name;

  const cb = document.createElement("input");
  cb.type = "checkbox";
  cb.id = "enzyme-" + key;
  const label = document.createElement("label");
  label.htmlFor = cb.id;
  label.textContent = name;
  const notes = document.createElement("input");
  notes.type = "text";
  notes.placeholder = "Notes";
  notes.className = "custom-enzyme-notes";

  row.append(cb, label, notes);
  return row;
}

function collectCustomEnzymes() {
  const out = {};
  document.querySelectorAll("#custom-enzymes-grid .enzyme-row").forEach(row => {
    out[row.dataset.enzymeKey] = {
      name: row.dataset.enzymeName,
      checked: row.querySelector('input[type="checkbox"]').checked,
      notes: row.querySelector(".custom-enzyme-notes").value || ""
    };
  });
  return out;
}

function applyCustomEnzymeValues(enzymes) {
  const grid = document.getElementById("custom-enzymes-grid");
  if (!grid) return;
  // Make sure a row exists for any custom enzyme recorded in this log
  Object.entries(enzymes).forEach(([key, val]) => {
    if (key.startsWith("custom_") && val && val.name &&
        !grid.querySelector(`[data-enzyme-key="${key}"]`)) {
      grid.appendChild(createCustomEnzymeRow(val.name));
    }
  });
  grid.querySelectorAll(".enzyme-row").forEach(row => {
    const val = enzymes[row.dataset.enzymeKey];
    row.querySelector('input[type="checkbox"]').checked = !!val?.checked;
    row.querySelector(".custom-enzyme-notes").value = val?.notes || "";
  });
}

async function getStoredCustomEnzymes() {
  const user = currentUser || auth.currentUser;
  if (!user) return [];
  try {
    const snap = await getDoc(doc(db, "users", user.uid, "logs", "food_settings"));
    if (snap.exists() && Array.isArray(snap.data().customEnzymes)) return snap.data().customEnzymes;
  } catch (err) {
    console.error("Error loading custom enzymes:", err);
    return null;
  }
  return [];
}

async function saveCustomEnzymes(list) {
  const user = auth.currentUser;
  if (!user) return;
  try {
    await setDoc(doc(db, "users", user.uid, "logs", "food_settings"), { customEnzymes: list }, { merge: true });
  } catch (err) {
    console.error("Error saving custom enzymes:", err);
  }
}

export async function loadUserCustomEnzymes() {
  const grid = document.getElementById("custom-enzymes-grid");
  if (!grid) return;
  const user = currentUser;
  const list = (await getStoredCustomEnzymes()) || [];
  if (currentUser !== user) return; // signed out or switched accounts meanwhile
  list.forEach(e => {
    if (e && e.name && !grid.querySelector(`[data-enzyme-key="${enzymeKey(e.name)}"]`)) {
      grid.appendChild(createCustomEnzymeRow(e.name));
    }
  });
}

// Setup Event Handlers
document.addEventListener("DOMContentLoaded", () => {
  // Load custom foods when page mounts
  loadUserCustomFoods();
  loadUserCustomEnzymes();

  const addEnzymeBtn = document.getElementById("add-custom-enzyme-btn");
  if (addEnzymeBtn) {
    addEnzymeBtn.onclick = async () => {
      const input = document.getElementById("new-enzyme-input");
      const name = input ? input.value.trim() : "";
      if (!name) return;
      const grid = document.getElementById("custom-enzymes-grid");
      const key = enzymeKey(name);
      const builtIn = ["no-fenol", "no fenol", "carb dgts", "carb digest", "chewable", "chew"];
      if (!key || key === "custom_" || builtIn.includes(name.toLowerCase()) ||
          grid.querySelector(`[data-enzyme-key="${key}"]`)) {
        input.value = "";
        return;
      }
      const list = await getStoredCustomEnzymes();
      if (!list) return warnListUnavailable();
      if (!list.some(e => enzymeKey(e.name) === key)) {
        list.push({ name });
        await saveCustomEnzymes(list);
      }
      grid.appendChild(createCustomEnzymeRow(name));
      input.value = "";
    };
  }

  const removeEnzymeBtn = document.getElementById("remove-selected-enzyme-btn");
  if (removeEnzymeBtn) {
    removeEnzymeBtn.onclick = async () => {
      const rows = Array.from(document.querySelectorAll("#custom-enzymes-grid .enzyme-row"))
        .filter(r => r.querySelector('input[type="checkbox"]').checked);
      if (!rows.length) return;
      const keys = new Set(rows.map(r => r.dataset.enzymeKey));
      const stored = await getStoredCustomEnzymes();
      if (!stored) return warnListUnavailable();
      const list = stored.filter(e => !keys.has(enzymeKey(e.name)));
      rows.forEach(r => r.remove());
      await saveCustomEnzymes(list);
    };
  }


  // Add Custom Food Handler
  const addFoodBtn = document.getElementById("add-custom-food-btn");
  if (addFoodBtn) {
    addFoodBtn.onclick = async () => {
      const nameInput = document.getElementById("new-food-input");
      const unitInput = document.getElementById("new-food-unit");

      const foodName = nameInput ? nameInput.value.trim() : "";
      const unit = unitInput ? unitInput.value.trim() : "";

      if (!foodName) return;

      const foodsContainer = document.getElementById("foods-grid");
      const existingInput = Array.from(foodsContainer.querySelectorAll('input[name="food-check"]')).find(
        input => input.value.toLowerCase() === foodName.toLowerCase()
      );

      // Prevent adding duplicate DOM rows
      if (existingInput) {
        nameInput.value = "";
        if (unitInput) unitInput.value = "";
        return;
      }

      let customFoods = await getStoredCustomFoods();
      if (!customFoods) return warnListUnavailable();
      if (!customFoods.some(f => f.name.toLowerCase() === foodName.toLowerCase())) {
        customFoods.push({ name: foodName, unit: unit, isHighlighted: true });
        await saveCustomFoodsToFirebase(customFoods);
      }

      const newRow = createFoodRowElement(foodName, unit, "", false, true);
      foodsContainer.appendChild(newRow);

      nameInput.value = "";
      if (unitInput) unitInput.value = "";
    };
  }

  // Remove Checked Custom Foods Handler
  const removeFoodBtn = document.getElementById("remove-selected-food-btn");
  if (removeFoodBtn) {
    removeFoodBtn.onclick = async () => {
      const container = document.getElementById("foods-grid");
      if (!container) return;

      const checkedInputs = container.querySelectorAll('input[name="food-check"]:checked');
      let customFoods = await getStoredCustomFoods();
      if (!customFoods) return warnListUnavailable();

      checkedInputs.forEach(input => {
        const foodName = input.value;
        const row = input.closest(".food-row");

        const isCustom = !BUILT_IN_FOODS.has(foodName.toLowerCase()) && customFoods.some(f => f.name.toLowerCase() === foodName.toLowerCase());
        if (isCustom) {
          customFoods = customFoods.filter(f => f.name.toLowerCase() !== foodName.toLowerCase());
          if (row) row.remove();
        }
      });

      await saveCustomFoodsToFirebase(customFoods);
    };
  }

  // Toggle Highlight Handler
  const toggleHighlightBtn = document.getElementById("toggle-highlight-btn");
  if (toggleHighlightBtn) {
    toggleHighlightBtn.onclick = async () => {
      const container = document.getElementById("foods-grid");
      if (!container) return;

      const checkedInputs = container.querySelectorAll('input[type="checkbox"]:checked');
      let customFoods = await getStoredCustomFoods();
      if (!customFoods) return warnListUnavailable();

      checkedInputs.forEach(input => {
        const row = input.closest(".food-row");
        if (!row) return;

        const foodName = input.value;
        const nowHighlighted = row.classList.toggle("new-food-highlight");

        const customIndex = customFoods.findIndex(f => f.name.toLowerCase() === foodName.toLowerCase());

        if (customIndex !== -1) {
          if (!nowHighlighted && BUILT_IN_FOODS.has(foodName.toLowerCase())) {
            // If standard food is un-highlighted, remove from custom list
            customFoods.splice(customIndex, 1);
          } else {
            customFoods[customIndex].isHighlighted = nowHighlighted;
          }
        } else if (nowHighlighted) {
          // Save highlighted standard food
          customFoods.push({ name: foodName, unit: "", isHighlighted: true });
        }
      });

      await saveCustomFoodsToFirebase(customFoods);
    };
  }
});

// Render Total Daily Formula Scoops
function renderFormulaCalendar(startDate, endDate, records) {
  const grid = document.getElementById("calendar-grid");
  const titleHeader = document.getElementById("calendar-title");
  if (!grid) return;
  grid.innerHTML = "";

  const [activeYearStr, activeMonthStr] = (window.activeCalendarMonth || new Date().toISOString().slice(0, 7)).split("-");
  const activeYear = parseInt(activeYearStr, 10);
  const activeMonthIndex = parseInt(activeMonthStr, 10) - 1;

  if (titleHeader) {
    const monthName = new Date(activeYear, activeMonthIndex, 1).toLocaleString("default", { month: "long" });
    titleHeader.innerText = `${monthName} ${activeYear} Formula Intake Calendar`;
  }

  // Calculate daily totals across all logs on the same date
  const dailyTotals = {};
  records.forEach(item => {
    const logData = item.data || item;
    const logDate = logData.date;
    if (!logDate || !logDate.startsWith(window.activeCalendarMonth)) return;

    // Support both formulaHydration and legacy formula keys
    const formulaEntries = logData.formulaHydration || logData.formula || [];
    
    let totalScoops = 0;
    formulaEntries.forEach(f => {
      // Handle both object format { amount: 12 } and direct numbers
      const scoops = typeof f === "object" ? parseFloat(f.amount || f.scoops || 0) : parseFloat(f || 0);
      totalScoops += isNaN(scoops) ? 0 : scoops;
    });

    if (totalScoops > 0) {
      dailyTotals[logDate] = (dailyTotals[logDate] || 0) + totalScoops;
    }
  });

  renderSummaryCalendarGrid(grid, activeYear, activeMonthIndex, dailyTotals, "scoops", "#f1c40f");
}

// Render Total Daily Water Cups
function renderWaterCalendar(startDate, endDate, records) {
  const grid = document.getElementById("calendar-grid");
  const titleHeader = document.getElementById("calendar-title");
  if (!grid) return;
  grid.innerHTML = "";

  const [activeYearStr, activeMonthStr] = (window.activeCalendarMonth || new Date().toISOString().slice(0,7)).split("-");
  const activeYear = parseInt(activeYearStr, 10);
  const activeMonthIndex = parseInt(activeMonthStr, 10) - 1;

  if (titleHeader) {
    const monthName = new Date(activeYear, activeMonthIndex, 1).toLocaleString("default", { month: "long" });
    titleHeader.innerText = `${monthName} ${activeYear} Water Intake Calendar`;
  }

  // Calculate daily totals
  const dailyTotals = {};
  records.forEach(item => {
    const logData = item.data || item;
    const logDate = logData.date;
    if (!logDate || !logDate.startsWith(window.activeCalendarMonth)) return;

    // Count recorded cups/water entries
    const waterEntries = logData.warmWater || logData.water || [];
    const totalCups = calculateWaterCups(logData.warmWater || logData.water);

    if (totalCups > 0) {
      dailyTotals[logDate] = (dailyTotals[logDate] || 0) + totalCups;
    }
  });

  renderSummaryCalendarGrid(grid, activeYear, activeMonthIndex, dailyTotals, "cups", "#1abc9c");
}

// Helper to render unified totals grid
function renderSummaryCalendarGrid(grid, activeYear, activeMonthIndex, dailyTotals, unitLabel, badgeColor, badgeFormatter) {
  const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  dayNames.forEach(day => {
    const header = document.createElement("div");
    header.style.fontWeight = "bold";
    header.innerText = day;
    grid.appendChild(header);
  });

  const firstDayIndex = new Date(activeYear, activeMonthIndex, 1).getDay();
  const totalDays = new Date(activeYear, activeMonthIndex + 1, 0).getDate();

  for (let i = 0; i < firstDayIndex; i++) {
    grid.appendChild(document.createElement("div"));
  }

  for (let d = 1; d <= totalDays; d++) {
    const monthStrFormatted = String(activeMonthIndex + 1).padStart(2, '0');
    const dayStrFormatted = String(d).padStart(2, '0');
    const fullDateKey = `${activeYear}-${monthStrFormatted}-${dayStrFormatted}`;
    const total = dailyTotals[fullDateKey];

    const cell = document.createElement("div");
    cell.style.cssText = "border: 1px solid var(--border); border-radius: 4px; padding: 4px 2px; min-height: 3.4375rem; background: var(--surface); display: flex; flex-direction: column; align-items: center;";

    const numSpan = document.createElement("span");
    numSpan.style.cssText = "font-weight: bold; font-size: 0.8rem; margin-bottom: 3px;";
    numSpan.innerText = d;
    cell.appendChild(numSpan);

    if (total > 0) {
      const badge = document.createElement("span");
      badge.style.cssText = `background-color: ${badgeColor}; color: #fff; border-radius: 3px; padding: 1px 4px; font-size: max(10px, 0.65rem); font-weight: 600; white-space: nowrap;`;
      badge.innerText = badgeFormatter ? badgeFormatter(total) : `${total} ${unitLabel}`;
      cell.appendChild(badge);
    }

    grid.appendChild(cell);
  }
}

function renderMonthNavigation(startDate, endDate) {
  const navContainer = document.getElementById("calendar-month-nav");
  if (!navContainer || !startDate || !endDate) return;
  navContainer.innerHTML = "";

  const monthsInRange = [];
  let curr = new Date(startDate + "T00:00:00");
  const last = new Date(endDate + "T00:00:00");

  while (curr <= last) {
    const yyyy = curr.getFullYear();
    const mm = String(curr.getMonth() + 1).padStart(2, "0");
    const key = `${yyyy}-${mm}`;
    if (!monthsInRange.includes(key)) monthsInRange.push(key);
    curr.setMonth(curr.getMonth() + 1);
    curr.setDate(1);
  }

  // Ensure default active month is set
  if (!window.activeCalendarMonth || !monthsInRange.includes(window.activeCalendarMonth)) {
    window.activeCalendarMonth = monthsInRange[0] || new Date().toISOString().slice(0, 7);
  }

  if (monthsInRange.length <= 1) return;

  monthsInRange.forEach(mKey => {
    const [yStr, mStr] = mKey.split("-");
    const mDate = new Date(parseInt(yStr, 10), parseInt(mStr, 10) - 1, 1);
    const btnLabel = mDate.toLocaleString("default", { month: "short", year: "numeric" });

    const btn = document.createElement("button");
    btn.type = "button";
    btn.innerText = btnLabel;
    btn.style.cssText = "padding: 4px 10px; font-size: 0.8rem; border-radius: 4px; border: 1px solid var(--border-strong); cursor: pointer;";

    if (mKey === window.activeCalendarMonth) {
      btn.style.backgroundColor = "var(--nav-button)";
      btn.style.color = "#ffffff";
      btn.style.fontWeight = "bold";
    } else {
      btn.style.backgroundColor = "var(--surface)";
      btn.style.color = "var(--text-2)";
    }

    btn.addEventListener("click", () => {
      window.activeCalendarMonth = mKey;
      renderAnalyticsChart();
    });

    navContainer.appendChild(btn);
  });
}

function renderMoodCalendar(startDate, endDate, records) {
  const grid = document.getElementById("calendar-grid");
  const titleHeader = document.getElementById("calendar-title");
  const navContainer = document.getElementById("calendar-month-nav");
  if (!grid) return;
  grid.innerHTML = "";

  if (!startDate || !endDate) return;

  const zoneColorMap = {
    "Blue Zone": "#3498db",
    "Green Zone": "#2ecc71",
    "Yellow Zone": "#f1c40f",
    "Red Zone": "#e74c3c"
  };

  const monthsInRange = [];
  let curr = new Date(startDate + "T00:00:00");
  const last = new Date(endDate + "T00:00:00");

  while (curr <= last) {
    const yyyy = curr.getFullYear();
    const mm = String(curr.getMonth() + 1).padStart(2, "0");
    const key = `${yyyy}-${mm}`;
    if (!monthsInRange.includes(key)) monthsInRange.push(key);
    curr.setMonth(curr.getMonth() + 1);
    curr.setDate(1);
  }

  if (!window.activeCalendarMonth || !monthsInRange.includes(window.activeCalendarMonth)) {
    window.activeCalendarMonth = monthsInRange[0];
  }

  const [activeYearStr, activeMonthStr] = window.activeCalendarMonth.split("-");
  const activeYear = parseInt(activeYearStr, 10);
  const activeMonthIndex = parseInt(activeMonthStr, 10) - 1;

  if (navContainer) {
    navContainer.innerHTML = "";
    if (monthsInRange.length > 1) {
      monthsInRange.forEach(mKey => {
        const [yStr, mStr] = mKey.split("-");
        const mDate = new Date(parseInt(yStr, 10), parseInt(mStr, 10) - 1, 1);
        const btnLabel = mDate.toLocaleString("default", { month: "short", year: "numeric" });

        const btn = document.createElement("button");
        btn.type = "button";
        btn.innerText = btnLabel;
        btn.style.padding = "4px 10px";
        btn.style.fontSize = "0.8rem";
        btn.style.borderRadius = "4px";
        btn.style.border = "1px solid var(--border-strong)";
        btn.style.cursor = "pointer";

        if (mKey === window.activeCalendarMonth) {
          btn.style.backgroundColor = "var(--nav-button)";
          btn.style.color = "#ffffff";
          btn.style.fontWeight = "bold";
        } else {
          btn.style.backgroundColor = "var(--surface)";
          btn.style.color = "var(--text-2)";
        }

        btn.addEventListener("click", () => {
          window.activeCalendarMonth = mKey;
          renderAnalyticsChart();
        });

        navContainer.appendChild(btn);
      });
    }
  }

  if (titleHeader) {
    const monthName = new Date(activeYear, activeMonthIndex, 1).toLocaleString("default", { month: "long" });
    titleHeader.innerText = `${monthName} ${activeYear} Mood Calendar`;
  }

  const dateItemsMap = {};

  records.forEach(item => {
    const logData = item.data || item;
    const logDate = logData.date;
    if (!logDate || !logDate.startsWith(window.activeCalendarMonth)) return;

    const rawList = logData.moodLogs || logData.moods || logData.mood || [];
    const list = Array.isArray(rawList) ? rawList : [rawList];

    list.forEach(entry => {
      if (!entry) return;

      const zoneName = typeof entry === "object" ? (entry.zone || entry.label || "") : String(entry);
      if (!zoneName) return;

      let rawTime = typeof entry === "object" ? (entry.time || "") : "";
      if (!rawTime) rawTime = logData.time || "";

      let displayTime = rawTime;
      if (rawTime && rawTime.includes(":")) {
        const [h, m] = rawTime.split(":");
        let hours = parseInt(h, 10);
        const suffix = hours >= 12 ? "PM" : "AM";
        hours = hours % 12 || 12;
        displayTime = `${hours}:${m} ${suffix}`;
      }

      const color = zoneColorMap[zoneName] || "#3498db";

      if (!dateItemsMap[logDate]) dateItemsMap[logDate] = [];
      dateItemsMap[logDate].push({
        label: zoneName,
        time: displayTime,
        color: color
      });
    });
  });

  const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  dayNames.forEach(day => {
    const header = document.createElement("div");
    header.style.fontWeight = "bold";
    header.style.padding = "4px 0";
    header.innerText = day;
    grid.appendChild(header);
  });

  const firstDayIndex = new Date(activeYear, activeMonthIndex, 1).getDay();
  const totalDays = new Date(activeYear, activeMonthIndex + 1, 0).getDate();

  for (let i = 0; i < firstDayIndex; i++) {
    grid.appendChild(document.createElement("div"));
  }

  for (let d = 1; d <= totalDays; d++) {
    const dayStr = String(d).padStart(2, '0');
    const monthStrFormatted = String(activeMonthIndex + 1).padStart(2, '0');
    const fullDateKey = `${activeYear}-${monthStrFormatted}-${dayStr}`;
    const entries = dateItemsMap[fullDateKey] || [];

    const cell = document.createElement("div");
    cell.style.border = "1px solid var(--border)";
    cell.style.borderRadius = "4px";
    cell.style.padding = "4px 2px";
    cell.style.minHeight = "55px";
    cell.style.backgroundColor = "var(--surface)";
    cell.style.display = "flex";
    cell.style.flexDirection = "column";
    cell.style.alignItems = "center";

    const numSpan = document.createElement("span");
    numSpan.style.fontWeight = "bold";
    numSpan.style.fontSize = "0.8rem";
    numSpan.style.marginBottom = "3px";
    numSpan.innerText = d;
    cell.appendChild(numSpan);

    const badgeContainer = document.createElement("div");
    badgeContainer.style.display = "flex";
    badgeContainer.style.flexDirection = "column";
    badgeContainer.style.gap = "2px";
    badgeContainer.style.width = "100%";
    badgeContainer.style.alignItems = "center";

    entries.forEach(entry => {
      const badge = document.createElement("span");
      badge.style.backgroundColor = entry.color;
      badge.style.color = (entry.color === "#f1c40f") ? "#333" : "#fff";
      badge.style.borderRadius = "3px";
      badge.style.padding = "1px 3px";
      badge.style.fontSize = "max(10px, 0.65rem)";
      badge.style.fontWeight = "600";
      badge.style.whiteSpace = "nowrap";
      badge.innerText = entry.time ? entry.time : entry.label;
      badge.title = `${entry.label}${entry.time ? ' at ' + entry.time : ''}`;
      badgeContainer.appendChild(badge);
    });

    cell.appendChild(badgeContainer);
    grid.appendChild(cell);
  }
}

function renderBehaviorCalendar(startDate, endDate, records, colorMap = {}) {
  const grid = document.getElementById("calendar-grid");
  const titleHeader = document.getElementById("calendar-title");
  const navContainer = document.getElementById("calendar-month-nav");
  if (!grid) return;
  grid.innerHTML = "";

  if (!startDate || !endDate) return;

  const monthsInRange = [];
  let curr = new Date(startDate + "T00:00:00");
  const last = new Date(endDate + "T00:00:00");

  while (curr <= last) {
    const yyyy = curr.getFullYear();
    const mm = String(curr.getMonth() + 1).padStart(2, "0");
    const key = `${yyyy}-${mm}`;
    if (!monthsInRange.includes(key)) monthsInRange.push(key);
    curr.setMonth(curr.getMonth() + 1);
    curr.setDate(1);
  }

  if (!window.activeCalendarMonth || !monthsInRange.includes(window.activeCalendarMonth)) {
    window.activeCalendarMonth = monthsInRange[0];
  }

  const [activeYearStr, activeMonthStr] = window.activeCalendarMonth.split("-");
  const activeYear = parseInt(activeYearStr, 10);
  const activeMonthIndex = parseInt(activeMonthStr, 10) - 1;

  if (navContainer) {
    navContainer.innerHTML = "";
    if (monthsInRange.length > 1) {
      monthsInRange.forEach(mKey => {
        const [yStr, mStr] = mKey.split("-");
        const mDate = new Date(parseInt(yStr, 10), parseInt(mStr, 10) - 1, 1);
        const btnLabel = mDate.toLocaleString("default", { month: "short", year: "numeric" });

        const btn = document.createElement("button");
        btn.type = "button";
        btn.innerText = btnLabel;
        btn.style.padding = "4px 10px";
        btn.style.fontSize = "0.8rem";
        btn.style.borderRadius = "4px";
        btn.style.border = "1px solid var(--border-strong)";
        btn.style.cursor = "pointer";

        if (mKey === window.activeCalendarMonth) {
          btn.style.backgroundColor = "var(--nav-button)";
          btn.style.color = "#ffffff";
          btn.style.fontWeight = "bold";
        } else {
          btn.style.backgroundColor = "var(--surface)";
          btn.style.color = "var(--text-2)";
        }

        btn.addEventListener("click", () => {
          window.activeCalendarMonth = mKey;
          renderAnalyticsChart();
        });

        navContainer.appendChild(btn);
      });
    }
  }

  if (titleHeader) {
    const monthName = new Date(activeYear, activeMonthIndex, 1).toLocaleString("default", { month: "long" });
    titleHeader.innerText = `${monthName} ${activeYear} Behavior Calendar`;
  }

  const dateItemsMap = {};

  records.forEach(item => {
    const logData = item.data || item;
    const logDate = logData.date;
    if (!logDate || !logDate.startsWith(window.activeCalendarMonth)) return;

    const rawList = logData.behaviorLogs || logData.behaviors || logData.behavior || [];
    const list = Array.isArray(rawList) ? rawList : [rawList];

    list.forEach(entry => {
      if (!entry) return;

      let rawLabel = typeof entry === "object" ? (entry.name || entry.label || entry.type || entry.behavior || "") : String(entry);
      rawLabel = rawLabel.trim();
      if (!rawLabel) return;

      const formattedLabel = rawLabel.charAt(0).toUpperCase() + rawLabel.slice(1);

      let rawTime = typeof entry === "object" ? (entry.time || entry.logTime || "") : "";
      if (!rawTime) rawTime = logData.time || "";

      let displayTime = rawTime;
      if (rawTime && rawTime.includes(":")) {
        const [h, m] = rawTime.split(":");
        let hours = parseInt(h, 10);
        const suffix = hours >= 12 ? "PM" : "AM";
        hours = hours % 12 || 12;
        displayTime = `${hours}:${m} ${suffix}`;
      }

      // Fallback to orange if color isn't in map
      const color = colorMap[formattedLabel] || "#e67e22";

      if (!dateItemsMap[logDate]) dateItemsMap[logDate] = [];
      dateItemsMap[logDate].push({
        label: formattedLabel,
        time: displayTime,
        color: color
      });
    });
  });

  const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  dayNames.forEach(day => {
    const header = document.createElement("div");
    header.style.fontWeight = "bold";
    header.style.padding = "4px 0";
    header.innerText = day;
    grid.appendChild(header);
  });

  const firstDayIndex = new Date(activeYear, activeMonthIndex, 1).getDay();
  const totalDays = new Date(activeYear, activeMonthIndex + 1, 0).getDate();

  for (let i = 0; i < firstDayIndex; i++) {
    grid.appendChild(document.createElement("div"));
  }

  for (let d = 1; d <= totalDays; d++) {
    const dayStr = String(d).padStart(2, '0');
    const monthStrFormatted = String(activeMonthIndex + 1).padStart(2, '0');
    const fullDateKey = `${activeYear}-${monthStrFormatted}-${dayStr}`;
    const entries = dateItemsMap[fullDateKey] || [];

    const cell = document.createElement("div");
    cell.style.border = "1px solid var(--border)";
    cell.style.borderRadius = "4px";
    cell.style.padding = "4px 2px";
    cell.style.minHeight = "55px";
    cell.style.backgroundColor = "var(--surface)";
    cell.style.display = "flex";
    cell.style.flexDirection = "column";
    cell.style.alignItems = "center";

    const numSpan = document.createElement("span");
    numSpan.style.fontWeight = "bold";
    numSpan.style.fontSize = "0.8rem";
    numSpan.style.marginBottom = "3px";
    numSpan.innerText = d;
    cell.appendChild(numSpan);

    const badgeContainer = document.createElement("div");
    badgeContainer.style.display = "flex";
    badgeContainer.style.flexDirection = "column";
    badgeContainer.style.gap = "2px";
    badgeContainer.style.width = "100%";
    badgeContainer.style.alignItems = "center";

    entries.forEach(entry => {
      const badge = document.createElement("span");
      badge.style.backgroundColor = entry.color;
      badge.style.color = (entry.color === "#f1c40f") ? "#333" : "#fff";
      badge.style.borderRadius = "3px";
      badge.style.padding = "1px 3px";
      badge.style.fontSize = "max(10px, 0.65rem)";
      badge.style.fontWeight = "600";
      badge.style.whiteSpace = "nowrap";
      badge.innerText = entry.time ? entry.time : entry.label;
      badge.title = `${entry.label}${entry.time ? ' at ' + entry.time : ''}`;
      badgeContainer.appendChild(badge);
    });

    cell.appendChild(badgeContainer);
    grid.appendChild(cell);
  }
}


function renderSummaryCalendar(startDate, endDate, records) {
  const grid = document.getElementById("calendar-grid");
  const titleHeader = document.getElementById("calendar-title");
  const navContainer = document.getElementById("calendar-month-nav");
  if (!grid) return;
  grid.innerHTML = "";

  if (!startDate || !endDate) return;

  // Extract all "YYYY-MM" months in the range
  const monthsInRange = [];
  let curr = new Date(startDate + "T00:00:00");
  const last = new Date(endDate + "T00:00:00");

  while (curr <= last) {
    const yyyy = curr.getFullYear();
    const mm = String(curr.getMonth() + 1).padStart(2, "0");
    const key = `${yyyy}-${mm}`;
    if (!monthsInRange.includes(key)) {
      monthsInRange.push(key);
    }
    curr.setMonth(curr.getMonth() + 1);
    curr.setDate(1);
  }

  if (!window.activeCalendarMonth || !monthsInRange.includes(window.activeCalendarMonth)) {
    window.activeCalendarMonth = monthsInRange[0];
  }

  const [activeYearStr, activeMonthStr] = window.activeCalendarMonth.split("-");
  const activeYear = parseInt(activeYearStr, 10);
  const activeMonthIndex = parseInt(activeMonthStr, 10) - 1;

  // Render Month Navigation Buttons
  if (navContainer) {
    navContainer.innerHTML = "";
    if (monthsInRange.length > 1) {
      monthsInRange.forEach(mKey => {
        const [yStr, mStr] = mKey.split("-");
        const mDate = new Date(parseInt(yStr, 10), parseInt(mStr, 10) - 1, 1);
        const btnLabel = mDate.toLocaleString("default", { month: "short", year: "numeric" });

        const btn = document.createElement("button");
        btn.type = "button";
        btn.innerText = btnLabel;
        btn.style.padding = "4px 10px";
        btn.style.fontSize = "0.8rem";
        btn.style.borderRadius = "4px";
        btn.style.border = "1px solid var(--border-strong)";
        btn.style.cursor = "pointer";

        if (mKey === window.activeCalendarMonth) {
          btn.style.backgroundColor = "var(--nav-button)";
          btn.style.color = "#ffffff";
          btn.style.fontWeight = "bold";
        } else {
          btn.style.backgroundColor = "var(--surface)";
          btn.style.color = "var(--text-2)";
        }

        btn.addEventListener("click", () => {
          window.activeCalendarMonth = mKey;
          renderAnalyticsChart();
        });

        navContainer.appendChild(btn);
      });
    }
  }

  if (titleHeader) {
    const monthName = new Date(activeYear, activeMonthIndex, 1).toLocaleString("default", { month: "long" });
    titleHeader.innerText = `${monthName} ${activeYear} Day Summary Calendar`;
  }

  // Group summary entries by date
  const dateSummaryMap = {};

  records.forEach(item => {
    const logData = item.data || item;
    const logDate = logData.date;
    if (!logDate || !logDate.startsWith(window.activeCalendarMonth)) return;

    const rawVal = String(logData.daySummaryStatus || logData.daySummary || logData.summary || "").toLowerCase();
    
    let label = "";
    let color = "";

    if (rawVal.includes("very good")) { label = "Very Good"; color = "#2ecc71"; }
    else if (rawVal.includes("very difficult")) { label = "Very Difficult"; color = "#e74c3c"; }
    else if (rawVal.includes("good")) { label = "Good"; color = "#3498db"; }
    else if (rawVal.includes("ok")) { label = "OK"; color = "#f1c40f"; }
    else if (rawVal.includes("difficult")) { label = "Difficult"; color = "#e67e22"; }

    if (label) {
      if (!dateSummaryMap[logDate]) dateSummaryMap[logDate] = [];
      dateSummaryMap[logDate].push({ label, color });
    }
  });

  // Days Header
  const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  dayNames.forEach(day => {
    const header = document.createElement("div");
    header.style.fontWeight = "bold";
    header.style.padding = "4px 0";
    header.innerText = day;
    grid.appendChild(header);
  });

  const firstDayIndex = new Date(activeYear, activeMonthIndex, 1).getDay();
  const totalDays = new Date(activeYear, activeMonthIndex + 1, 0).getDate();

  for (let i = 0; i < firstDayIndex; i++) {
    grid.appendChild(document.createElement("div"));
  }

  for (let d = 1; d <= totalDays; d++) {
    const dayStr = String(d).padStart(2, '0');
    const monthStrFormatted = String(activeMonthIndex + 1).padStart(2, '0');
    const fullDateKey = `${activeYear}-${monthStrFormatted}-${dayStr}`;
    const entries = dateSummaryMap[fullDateKey] || [];

    const cell = document.createElement("div");
    cell.style.border = "1px solid var(--border)";
    cell.style.borderRadius = "4px";
    cell.style.padding = "4px 2px";
    cell.style.minHeight = "55px";
    cell.style.backgroundColor = "var(--surface)";
    cell.style.display = "flex";
    cell.style.flexDirection = "column";
    cell.style.alignItems = "center";

    const numSpan = document.createElement("span");
    numSpan.style.fontWeight = "bold";
    numSpan.style.fontSize = "0.8rem";
    numSpan.style.marginBottom = "3px";
    numSpan.innerText = d;
    cell.appendChild(numSpan);

    const badgeContainer = document.createElement("div");
    badgeContainer.style.display = "flex";
    badgeContainer.style.flexDirection = "column";
    badgeContainer.style.gap = "2px";
    badgeContainer.style.width = "100%";
    badgeContainer.style.alignItems = "center";

    entries.forEach(entry => {
      const badge = document.createElement("span");
      badge.style.backgroundColor = entry.color;
      badge.style.color = (entry.color === "#f1c40f") ? "#333" : "#fff";
      badge.style.borderRadius = "3px";
      badge.style.padding = "1px 4px";
      badge.style.fontSize = "max(10px, 0.65rem)";
      badge.style.fontWeight = "600";
      badge.style.whiteSpace = "nowrap";
      badge.innerText = entry.label;
      badgeContainer.appendChild(badge);
    });

    cell.appendChild(badgeContainer);
    grid.appendChild(cell);
  }
}

// ---------- Introductions: foods, medicines, enzymes ----------
const INTRO_WORDS = { food: "Food", enzyme: "Enzyme", medicine: "Medicine" };

// All rows of the Morning, Evening and Bedtime lists in a log (or in the saved defaults)
function listedMedicines(lists) {
  return [lists.morningMeds, lists.eveningMeds, lists.bedtimeMeds]
    .flatMap(section => Array.isArray(section?.list) ? section.list : (Array.isArray(section) ? section : []))
    .filter(m => m?.name);
}

// Every new log starts with a pre-filled "Cromolyn" row, so without a time it wasn't taken
function timedMedicines(log) {
  return [...(log.cromolynMeds || []), ...(log.herbalMeds || [])]
    .filter(m => m?.name && (m.time || m.name.trim().toLowerCase() !== "cromolyn"));
}

function wasTaken(med) {
  return !["discontinued", "unchecked", false].includes(med.active);
}

// Names of everything of this kind that was actually taken in one log
function getItemsTaken(mode, log) {
  if (mode === "enzyme") {
    const builtIn = { noFenol: "No-Fenol", carbDgts: "Carb Digest", chew: "Chewable" };
    return Object.entries(log.enzymes || {})
      .filter(([, v]) => v?.checked)
      .map(([key, v]) => builtIn[key] || v.name);
  }

  if (mode === "medicine") {
    return [...timedMedicines(log), ...listedMedicines(log).filter(wasTaken)].map(m => m.name);
  }

  const foods = [log.foods, log.foodData, ...(Array.isArray(log.soups) ? log.soups.map(soup => soup?.ingredients) : [])];
  return foods.flat().filter(Boolean)
    .map(f => typeof f === "object" ? (f.name || f.food || f.label || "") : String(f));
}

function cleanItemName(rawName) {
  return String(rawName || "").replace(/_/g, " ").replace(/\s+/g, " ").trim();
}

// ---------- Medicine names ----------
// The user's own answers about which spellings are the same medicine, stored in
// users/{uid}/logs/medicine_groups. The logs themselves are never changed.
//   same:      { "iberigast": "iberogast" }   shown and counted as the second name
//   different: { "a|b": true }                asked once, don't ask again
let medicineGroups = { same: {}, different: {} };

async function loadMedicineGroups(user) {
  try {
    const snap = await getDoc(doc(db, "users", user.uid, "logs", "medicine_groups"));
    if (currentUser?.uid !== user.uid) return; // signed out or switched accounts meanwhile
    const data = snap.exists() ? snap.data() : {};
    medicineGroups = { same: data.same || {}, different: data.different || {} };
    if (allPastRecords.length) renderAnalyticsChart();
  } catch (err) {
    console.error("Error loading medicine groups:", err);
  }
}

async function saveMedicineGroups(change) {
  if (!currentUser) return;
  try {
    // Merging adds one answer at a time, so earlier answers are never overwritten
    await setDoc(doc(db, "users", currentUser.uid, "logs", "medicine_groups"), change, { merge: true });
    medicineGroups = {
      same: { ...medicineGroups.same, ...change.same },
      different: { ...medicineGroups.different, ...change.different }
    };
  } catch (err) {
    console.error("Error saving medicine groups:", err);
    alert("Couldn't save to your account. Please try again.");
  }
  renderAnalyticsChart();
}

const MED_UNIT = "(?:caps?|capsules?|tabs?|tablets?|pills?|softgels?|gumm(?:y|ies)|drops?|sprays?|puffs?|scoops?|packets?|sachets?|doses?|units?|iu|mg|mcg|ug|µg|g|grams?|ml|cc|oz|tsp|tbsp|teaspoons?|tablespoons?)";
const MED_NUMBER = "x?(?:\\d+(?:[.,/-]\\d+)*[½¼¾]?|[½¼¾])x?";
const IS_MED_UNIT = new RegExp(`^${MED_UNIT}$`, "i");
const IS_MED_NUMBER = new RegExp(`^${MED_NUMBER}$`, "i");
const IS_MED_AMOUNT = new RegExp(`^${MED_NUMBER}${MED_UNIT}$`, "i");

// The medicine without its amount: "Zenpep 1 cap" and "*2 Zenpep" are both "Zenpep".
// Numbers that belong to the name stay, as in "Vitamin D3", "Vitamin B 12" or "Omega 3".
function splitMedicineName(rawName) {
  const name = cleanItemName(rawName);
  const words = name.replace(/[()[\]*•]/g, " ").split(/\s+/).map(w => w.replace(/[,:;.-]+$/, "")).filter(Boolean);
  const kept = [];
  const amounts = [];
  for (let i = 0; i < words.length; i++) {
    if (IS_MED_AMOUNT.test(words[i])) { amounts.push(words[i]); continue; }
    if (IS_MED_NUMBER.test(words[i])) {
      if (IS_MED_UNIT.test(words[i + 1] || "")) { amounts.push(`${words[i]} ${words[++i]}`); continue; }
      const before = kept[kept.length - 1] || "";
      if (!(/^\d{1,2}$/.test(words[i]) && /^(?:[a-z]|omega|coq)$/i.test(before))) { amounts.push(words[i]); continue; }
    }
    kept.push(words[i]);
  }
  return kept.length ? { base: kept.join(" "), amounts } : { base: name, amounts: [] };
}

function medicineBaseName(rawName) {
  return splitMedicineName(rawName).base;
}

// Whether an amount was typed with the name, such as "1 cap". The 3 in "Vitamin D3" isn't one.
function hasMedicineAmount(rawName) {
  const numbers = text => (text.match(/[\d½¼¾]/g) || []).join("");
  return numbers(cleanItemName(rawName)) !== numbers(medicineBaseName(rawName));
}

// Swaps the medicine's name and leaves any amount around it as it was typed
function replaceMedicineName(typed, newName) {
  const base = medicineBaseName(typed);
  const at = typed.toLowerCase().indexOf(base.toLowerCase());
  return at < 0 ? newName : typed.slice(0, at) + newName + typed.slice(at + base.length);
}

// Follows the user's "same medicine" answers to the name to use
function groupedMedicineKey(key) {
  const seen = new Set();
  while (medicineGroups.same[key] && !seen.has(key)) {
    seen.add(key);
    key = medicineGroups.same[key];
  }
  return key;
}

function medicineKey(rawName) {
  return groupedMedicineKey(medicineBaseName(rawName).toLowerCase());
}

// Typing mistakes between two words. Two swapped letters count as one.
function countTypos(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 0; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

// Whether two names might be the same medicine. Only ever used to ask, never to decide.
function mayBeSameMedicine(a, b) {
  if (a === b) return false;
  if (a.replace(/[\s-]/g, "") === b.replace(/[\s-]/g, "")) return true;
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  if (short.length >= 4 && long.startsWith(short + " ")) return true;

  // Short words must match exactly, so "Vitamin C" and "Vitamin D" are never mixed up
  const wordsA = a.split(" ");
  const wordsB = b.split(" ");
  return wordsA.length === wordsB.length && wordsA.every((word, i) => {
    if (word === wordsB[i]) return true;
    const length = Math.min(word.length, wordsB[i].length);
    return length >= 5 && countTypos(word, wordsB[i]) <= (length >= 8 ? 2 : 1);
  });
}

function wereMarkedDifferent(a, b) {
  return !!medicineGroups.different[[a, b].sort().join("|")];
}

const capitalize = text => text.charAt(0).toUpperCase() + text.slice(1);

// Every item with the dates it was logged, oldest first. Names match regardless of
// upper/lower case and extra spaces; the first spelling used is the one shown.
// Medicines also match regardless of the amount, and by the user's "same medicine" answers.
function getItemHistory(mode, records) {
  const items = new Map();
  records
    .map(item => item.data || item)
    .filter(log => log.date)
    .sort((a, b) => a.date.localeCompare(b.date))
    .forEach(log => {
      getItemsTaken(mode, log).forEach(rawName => {
        const typed = cleanItemName(rawName);
        if (!typed) return;
        const name = mode === "medicine" ? medicineBaseName(typed) : typed;
        const ownKey = name.toLowerCase();
        const key = mode === "medicine" ? groupedMedicineKey(ownKey) : ownKey;
        if (!items.has(key)) items.set(key, { key, name: "", dates: [], spellings: new Map(), grouped: new Set() });
        const item = items.get(key);
        if (!item.name && ownKey === key) item.name = capitalize(name);
        if (ownKey !== key) item.grouped.add(ownKey);
        if (!item.spellings.has(typed.toLowerCase())) item.spellings.set(typed.toLowerCase(), typed);
        if (mode === "medicine" && hasMedicineAmount(typed)) item.latestWithAmount = typed;
        if (item.dates[item.dates.length - 1] !== log.date) item.dates.push(log.date);
      });
    });
  return [...items.values()].map(item => ({ ...item, name: item.name || capitalize(item.key) }));
}

// Asks about names that look like the same medicine, just under the calendar
function renderMedicineMatches(history) {
  const panel = document.getElementById("medicine-matches");
  if (!panel) return;
  panel.replaceChildren();

  const pairs = [];
  history.forEach((a, i) => history.slice(i + 1).forEach(b => {
    if (mayBeSameMedicine(a.key, b.key) && !wereMarkedDifferent(a.key, b.key)) pairs.push([a, b]);
  }));
  panel.classList.toggle("hidden", !pairs.length);
  if (!pairs.length) return;

  const title = document.createElement("h4");
  title.textContent = "Same medicine?";
  const note = document.createElement("p");
  note.className = "compare-note";
  note.textContent = "These names look alike. Your logs won't be changed, only how they're counted here.";
  panel.append(title, note);

  pairs.slice(0, 5).forEach(([a, b]) => {
    const row = document.createElement("div");
    row.className = "medicine-match";
    const question = document.createElement("p");
    question.textContent = `Are "${a.name}" and "${b.name}" the same medicine?`;
    const addAnswer = (label, change) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = label;
      button.addEventListener("click", () => {
        panel.querySelectorAll("button").forEach(other => { other.disabled = true; });
        saveMedicineGroups(change);
      });
      row.append(button);
    };
    row.append(question);
    addAnswer(`Yes, call it ${a.name}`, { same: { [b.key]: a.key } });
    addAnswer(`Yes, call it ${b.name}`, { same: { [a.key]: b.key } });
    addAnswer("No, different", { different: { [[a.key, b.key].sort().join("|")]: true } });
    panel.append(row);
  });
}

// Other spellings counted under a medicine, with a way to undo the user's own grouping
function describeSpellings(item) {
  const box = document.createElement("div");
  box.className = "medicine-spellings";
  const others = [...item.spellings].filter(([key]) => key !== item.key).map(([, typed]) => typed);
  if (others.length) box.append(`Also logged as: ${others.join(", ")}`);
  item.grouped.forEach(key => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = `Separate ${capitalize(key)}`;
    button.addEventListener("click", () => {
      button.disabled = true;
      saveMedicineGroups({ same: { [key]: null } });
    });
    box.append(button);
  });
  return box;
}

// ---------- "Did you mean" above a medicine name being typed ----------
const MED_NAME_FIELDS = ".med-name, .cromolyn-name, .herbal-name";

// Up to two medicines from earlier logs that the typed name may be meant to be
function suggestMedicines(typed) {
  const ownKey = medicineBaseName(typed).toLowerCase();
  if (ownKey.length < 3) return [];

  const history = getItemHistory("medicine", window.allRecords || []);
  const groupKey = groupedMedicineKey(ownKey);
  let matches;
  if (groupKey !== ownKey) {
    matches = history.filter(item => item.key === groupKey);
  } else {
    // A name that has been used before is probably right, unless a similar one is used more
    const timesUsed = history.find(item => item.key === ownKey)?.dates.length || 0;
    matches = history.filter(item => item.key !== ownKey && item.dates.length > timesUsed &&
      !wereMarkedDifferent(item.key, ownKey) &&
      (mayBeSameMedicine(item.key, ownKey) || (!timesUsed && item.key.startsWith(ownKey))));
  }

  matches = matches.sort((a, b) => b.dates.length - a.dates.length).slice(0, 2);
  const names = matches.map(item => replaceMedicineName(typed, item.name));
  if (hasMedicineAmount(typed)) return names;

  // Without an amount, also offer the one logged most recently, right after its medicine
  const known = matches.length ? matches : history.filter(item => item.key === ownKey);
  const at = known.findIndex(item => item.latestWithAmount);
  if (at >= 0) names.splice(at + 1, 0, replaceMedicineName(known[at].latestWithAmount, known[at].name));
  return names;
}

function updateMedicineSuggestion(input) {
  const row = input.closest(".dynamic-row, .dynamic-med-row");
  let box = row.previousElementSibling?.medicineRow === row ? row.previousElementSibling : null;
  const names = suggestMedicines(input.value);
  if (!names.length) {
    box?.remove();
    return;
  }

  if (!box) {
    box = document.createElement("div");
    box.className = "medicine-suggestion";
    box.setAttribute("role", "status");
    box.medicineRow = row;
    row.before(box);
  }
  box.replaceChildren("Did you mean");
  names.forEach(name => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = `${name}?`;
    // Keep the cursor in the field, so the unfinished spelling isn't saved first
    button.addEventListener("mousedown", e => e.preventDefault());
    button.addEventListener("click", () => {
      input.value = name;
      input.dispatchEvent(new Event("change", { bubbles: true }));
      box.remove();
    });
    box.append(button);
  });
}

logForm.addEventListener("input", (e) => {
  if (e.target.matches(MED_NAME_FIELDS)) updateMedicineSuggestion(e.target);
});

// Rows can be removed or rebuilt; their suggestion goes with them
new MutationObserver(() => {
  logForm.querySelectorAll(".medicine-suggestion").forEach(box => {
    if (!box.medicineRow.isConnected) box.remove();
  });
}).observe(logForm, { childList: true, subtree: true });

// Whether a medicine has been stopped.
// Morning, Evening and Bedtime meds follow the user's current lists: marked ✕ or deleted means
// stopped, and marked ✓ means it isn't. One left blank is stopped after a week without being taken.
// Cromolyn and herbal rows start empty in every log, so a missing one says nothing by itself.
// Those also count as stopped after a week without being logged.
const STOPPED_AFTER_DAYS = 7;

function isMedicineStopped(item, records) {
  const lastTaken = item.dates[item.dates.length - 1];
  const logs = records.map(r => r.data || r).filter(log => log.date);
  const lastLog = logs.reduce((latest, log) => log.date > latest ? log.date : latest, lastTaken);
  const isThisOne = med => medicineKey(med.name) === item.key;
  const notTakenForAWeek = countDays(lastTaken, lastLog) > STOPPED_AFTER_DAYS;

  const wasInLists = logs.some(log => log.date === lastTaken && listedMedicines(log).some(m => isThisOne(m) && wasTaken(m)));
  if (wasInLists) {
    // If the current lists couldn't be read, the newest log is the next best thing
    const current = currentMedicineLists
      ? listedMedicines(currentMedicineLists)
      : logs.filter(log => log.date === lastLog).flatMap(listedMedicines);
    const listed = current.filter(m => isThisOne(m) && m.active !== "discontinued");
    return !listed.length || (notTakenForAWeek && !listed.some(wasTaken));
  }

  const discontinuedLater = logs.some(log => log.date > lastTaken &&
    listedMedicines(log).some(m => isThisOne(m) && m.active === "discontinued"));
  return discontinuedLater || notTakenForAWeek;
}

// An average type can hide a change (types 1 and 7 average to a normal-looking 4), so types
// are also counted by group.
const BM_TYPE_GROUPS = [["Hard (types 1-2)", 1, 2], ["Normal (types 3-5)", 3, 5], ["Loose (types 6-7)", 6, 7]];

// Numbers that can be compared before and after. "daily" stats have one total per day;
// "rating" stats have one value per entry. blankIsZero: a log without entries means 0.
// "kinds" stats count each kind of entry separately: "share" ones as a part of all entries,
// the others as times per day.
const entriesOf = (value) => (Array.isArray(value) ? value : [value]).filter(Boolean);
const textOf = (entry, ...fields) => cleanItemName(typeof entry === "string" ? entry : fields.map(field => entry[field]).find(Boolean));

function painLevelsOf(log) {
  return entriesOf(log.painLogs).map(entry => {
    const level = textOf(entry, "level", "painLevel", "value").toLowerCase();
    const known = ["severe", "medium", "minor", "no"].find(word => level.startsWith(word));
    return known ? `${capitalize(known)} pain` : "";
  }).filter(Boolean);
}
const behaviorsOf = log => entriesOf(log.behaviorLogs || log.behaviors || log.behavior)
  .map(entry => textOf(entry, "name", "type", "label", "behavior")).filter(Boolean);

const COMPARE_STATS = {
  bm: { label: "Bowel movements per day", noun: ["bowel movement", "bowel movements"], blankIsZero: true, count: log => (log.bowelMovements || []).filter(b => b?.type && b.type !== "No BM").length },
  bmType: { label: "Bowel movement type", menuLabel: "Bowel movement type and color", rating: true, groups: BM_TYPE_GROUPS, values: log => (log.bowelMovements || []).map(b => parseFloat(b?.type)).filter(n => !isNaN(n)) },
  bmColor: {
    label: "Bowel movement color", partOf: "bmType", none: "No colors recorded",
    kinds: { share: true, what: "How many out of all recorded colors were each color:", list: log => entriesOf(log.bowelMovements).filter(b => b.type !== "No BM").map(b => textOf(b, "color")).filter(Boolean) }
  },
  formula: { label: "Formula (scoops per day)", noun: ["scoop of formula", "scoops of formula"], blankIsZero: true, totals: "formula" },
  water: { label: "Water (cups per day)", noun: ["cup of water", "cups of water"], blankIsZero: true, totals: "water" },
  walk: { label: "Walking (minutes per day)", noun: ["minute of walking", "minutes of walking"], totals: "walk" },
  sleep: { label: "Sleep (hours per day)", noun: ["hour of sleep", "hours of sleep"], totals: "sleep" },
  pain: {
    label: "Pain level", noun: ["pain log", "pain logs"], none: "No pain recorded", blankIsZero: true,
    count: log => painLevelsOf(log).filter(level => level !== "No pain").length,
    kinds: { fixed: ["Minor pain", "Medium pain", "Severe pain"], detailsOnly: ["No pain"], what: "Average times per day:", list: painLevelsOf }
  },
  mood: {
    label: "Mood", none: "No moods recorded",
    kinds: { share: true, keepCase: true, fixed: ["Blue Zone", "Green Zone", "Yellow Zone", "Red Zone"], what: "How many out of all mood logs were each zone:", list: log => entriesOf(log.moodLogs || log.moods || log.mood).map(entry => textOf(entry, "zone", "label", "type")).filter(Boolean) }
  },
  behavior: {
    label: "Behavior", noun: ["behavior log", "behavior logs"], none: "No behaviors recorded", blankIsZero: true,
    count: log => behaviorsOf(log).length,
    kinds: { what: "Average times per day:", list: behaviorsOf }
  }
};

function shiftDate(dateStr, days) {
  const d = new Date(dateStr + "T00:00:00");
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function countDays(start, end) {
  return Math.round((new Date(end + "T00:00:00") - new Date(start + "T00:00:00")) / 86400000) + 1;
}

// Average, highest and lowest of one stat between two dates, or null if nothing was recorded.
// Averages count days without a log as 0, the same as the other analytics averages.
// How often each kind was logged in a period: { total, days, counts: Map(key -> { name, count }) }
function summarizeKinds(kinds, records, period) {
  const logs = records.map(item => item.data || item)
    .filter(log => log.date && log.date >= period.start && log.date <= period.end);
  const counts = new Map();
  logs.flatMap(kinds.list).forEach(name => {
    const key = name.toLowerCase();
    counts.set(key, { name: counts.get(key)?.name || capitalize(name), count: (counts.get(key)?.count || 0) + 1 });
  });
  const hidden = (kinds.detailsOnly || []).reduce((sum, name) => sum + (counts.get(name.toLowerCase())?.count || 0), 0);
  const total = [...counts.values()].reduce((sum, kind) => sum + kind.count, 0) - hidden;
  return { hasLogs: logs.length > 0, total, days: countDays(period.start, period.end), counts };
}

function summarizeStat(stat, records, period) {
  const logs = records.map(item => item.data || item)
    .filter(log => log.date && log.date >= period.start && log.date <= period.end);
  let values;

  if (stat.rating) {
    values = logs.flatMap(stat.values);
  } else {
    let byDate = {};
    if (stat.totals) byDate = getAllDailyTotals(stat.totals, logs);
    else logs.forEach(log => { byDate[log.date] = (byDate[log.date] || 0) + stat.count(log); });
    if (stat.blankIsZero) logs.forEach(log => { byDate[log.date] = byDate[log.date] || 0; });
    values = Object.values(byDate);
  }
  if (!values.length) return null;

  const total = values.reduce((sum, v) => sum + v, 0);
  return {
    average: total / (stat.rating ? values.length : countDays(period.start, period.end)),
    highest: Math.max(...values),
    lowest: Math.min(...values),
    groups: (stat.groups || []).map(([, from, to]) => {
      const count = values.filter(v => v >= from && v <= to).length;
      return { count, percent: Math.round((count / values.length) * 100) };
    })
  };
}

// ---- Dosage changes ----
// Enteragram has its own section with its own dose box, so it is added to the medicines here
const ENTERAGRAM = "Enteragram";

function enteragramDoses(log) {
  return (log.enteragramDoses || []).filter(entry => entry?.dose || entry?.time);
}

// Formula has its own section too. Its "dosage" is the total number of scoops in a day.
const FORMULA = "Formula";
// Formula varies more than a medicine does, so a change only counts between steady amounts
const STEADY_FORMULA_DAYS = 3;

function withOwnSections(history, records) {
  const logs = records.map(r => r.data || r).filter(log => log.date);
  const sections = [
    [ENTERAGRAM, logs.filter(log => enteragramDoses(log).length).map(log => log.date)],
    [FORMULA, Object.keys(getAllDailyTotals("formula", logs))]
  ];
  return sections.reduce((all, [name, dates]) => {
    if (!dates.length) return all;
    const key = medicineKey(name);
    const known = all.find(item => item.key === key);
    const item = { ...(known || { key, name, ownSection: true }), dates: [...new Set([...dates, ...(known?.dates || [])])].sort() };
    return [...all.filter(other => other !== known), item];
  }, history);
}

// "1 1/2 caps" becomes { count: 1.5, unit: "cap" }. Anything less clear is kept as text.
function parseAmount(text) {
  const clean = text.toLowerCase().replace(/[*•()[\]]/g, " ").replace(/\s+/g, " ").trim()
    .replace(/\s*(?:(?:a|per|each|every|x)\s+)?(?:day|daily)$/, "");
  const match = clean.match(/^x?\s*(\d+(?:[.,]\d+)?)?\s*(\d+\/\d+|[½¼¾])?\s*x?\s*([a-zµ]+)?\.?$/);
  if (!match || !(match[1] || match[2])) return { text: text.trim() };

  let whole = match[1] || "0";
  let fraction = match[2] || "";
  if (match[1] && /^\d+\//.test(fraction) && !/^x?\s*\d+\s+\d+\//.test(clean)) {
    fraction = whole + fraction; // "12/5" isn't 1 and 2/5
    whole = "0";
  }
  const [top, bottom] = ({ "½": "1/2", "¼": "1/4", "¾": "3/4" }[fraction] || fraction || "0/1").split("/").map(Number);
  whole = Number(/^\d{1,3},\d{3}$/.test(whole) ? whole.replace(",", "") : whole.replace(",", "."));
  const count = whole + top / bottom;
  if (!Number.isFinite(count)) return { text: text.trim() };

  const word = match[3] || "";
  const same = { capsule: "cap", tablet: "tab", gummies: "gummy", ug: "mcg", "µg": "mcg", gram: "g", cc: "ml", teaspoon: "tsp", tablespoon: "tbsp" };
  const singular = word.length > 2 ? word.replace(/s$/, "") : word;
  return { count, unit: same[word] || same[singular] || singular };
}

// Total for one day: { times, amount }. The amount is null when any of the day's entries has none.
function addUpDoses(texts) {
  const times = texts.length;
  if (texts.some(text => !text)) return { times, amount: null };
  const amounts = texts.map(parseAmount);
  const units = new Set(amounts.map(a => a.unit).filter(Boolean));
  if (amounts.every(a => a.count !== undefined) && units.size <= 1) {
    const count = Math.round(amounts.reduce((sum, a) => sum + a.count, 0) * 1000) / 1000;
    return { times, amount: { count, unit: [...units][0] || "" } };
  }
  const repeated = new Map();
  texts.forEach(text => repeated.set(text.toLowerCase(), { text, times: (repeated.get(text.toLowerCase())?.times || 0) + 1 }));
  const text = [...repeated.keys()].sort().map(key => {
    const entry = repeated.get(key);
    return entry.times > 1 ? `${entry.text} × ${entry.times}` : entry.text;
  }).join(" + ");
  return { times, amount: { text } };
}

function doseTextOf(med) {
  const typed = String(med.dosage || "").trim();
  if (typed) return typed;
  const { amounts } = splitMedicineName(med.name);
  // "2 Mesalamine 2" could mean several things, so it isn't read as an amount
  return amounts.length > 1 && amounts.some(a => /^[\d.,/½¼¾-]+$/.test(a)) ? "" : amounts.join(" ");
}

// What was taken of one medicine on each day, oldest first: [[date, { times, amount }]]
function getDailyDoses(key, records) {
  if (key === medicineKey(FORMULA)) {
    return Object.entries(getAllDailyTotals("formula", records)).sort(([a], [b]) => a.localeCompare(b))
      .map(([date, count]) => [date, { times: 1, amount: { count, unit: "scoop" } }]);
  }

  const days = new Map();
  records.map(r => r.data || r).filter(log => log.date).forEach(log => {
    if (!days.has(log.date)) days.set(log.date, { timed: new Map(), morningMeds: [], eveningMeds: [], bedtimeMeds: [] });
    const day = days.get(log.date);

    // A day can have several logs, and each new log starts with the full Morning, Evening and
    // Bedtime lists. So those count once a day, as do identical entries at the same time.
    ["morningMeds", "eveningMeds", "bedtimeMeds"].forEach(section => {
      const taken = listedMedicines({ [section]: log[section] })
        .filter(m => wasTaken(m) && medicineKey(m.name) === key).map(doseTextOf);
      const filled = list => list.filter(Boolean).length;
      if (taken.length > day[section].length || (taken.length === day[section].length && filled(taken) >= filled(day[section]))) {
        day[section] = taken;
      }
    });

    const inThisLog = new Map();
    const timed = timedMedicines(log).filter(m => medicineKey(m.name) === key).map(m => ({ time: m.time, text: doseTextOf(m) }));
    if (key === medicineKey(ENTERAGRAM)) {
      timed.push(...enteragramDoses(log).map(entry => ({ time: entry.time, text: String(entry.dose || "").trim() })));
    }
    timed.forEach(({ time, text }) => {
      const id = `${time || ""}|${text}`;
      inThisLog.set(id, [...(inThisLog.get(id) || []), text]);
    });
    inThisLog.forEach((texts, id) => {
      if (texts.length > (day.timed.get(id)?.length || 0)) day.timed.set(id, texts);
    });
  });

  return [...days]
    .map(([date, day]) => [date, [...[...day.timed.values()].flat(), ...day.morningMeds, ...day.eveningMeds, ...day.bedtimeMeds]])
    .filter(([, texts]) => texts.length)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, texts]) => [date, addUpDoses(texts)]);
}

// A day without an amount counts as the same dose if it was taken as many times
function isSameDose(a, b) {
  if (!a.amount || !b.amount) return a.times === b.times;
  if (a.amount.count === undefined || b.amount.count === undefined) {
    return (a.amount.text || "").toLowerCase() === (b.amount.text || "").toLowerCase() && a.amount.count === b.amount.count;
  }
  return a.amount.count === b.amount.count && (a.amount.unit === b.amount.unit || !a.amount.unit || !b.amount.unit);
}

function formatDose({ times, amount }) {
  if (!amount) return times === 1 ? "once a day" : `${times} times a day`;
  if (amount.text) return `${amount.text} a day`;
  const { count, unit } = amount;
  if (!unit) return `${count} a day`;
  const plural = /^(?:mg|mcg|g|kg|ml|l|iu|oz|tsp|tbsp)$/.test(unit) || count <= 1 ? unit : unit === "gummy" ? "gummies" : `${unit}s`;
  return `${count} ${plural} a day`;
}

// Every time the daily dose changed, newest first: [{ date, from, to }].
// "from" and "to" are the stretches of days on each dose: { dose, start, end, days }
function getDoseChanges(item, records) {
  const isGap = (from, to) => countDays(from, to) - 2 > STOPPED_AFTER_DAYS;
  const stretches = [];
  getDailyDoses(item.key, records).forEach(([date, dose]) => {
    const last = stretches[stretches.length - 1];
    if (last && isSameDose(last.dose, dose) && !isGap(last.end, date)) {
      last.end = date;
      last.days++;
      if (!last.dose.amount) last.dose = dose;
    } else {
      stretches.push({ dose, start: date, end: date, days: 1 });
    }
  });

  // One odd day that goes straight back is more likely a missed dose than a change
  for (let i = 1; i < stretches.length - 1; i++) {
    const [before, odd, after] = stretches.slice(i - 1, i + 2);
    if (odd.days === 1 && isSameDose(before.dose, after.dose) && !isGap(before.end, after.start)) {
      stretches.splice(i - 1, 3, {
        dose: before.dose.amount ? before.dose : after.dose,
        start: before.start, end: after.end, days: before.days + 1 + after.days
      });
      i--;
    }
  }

  // An amount can only be compared with another amount, and "2 times" with another number of times
  return stretches.flatMap((to, i) => {
    const earlier = stretches.slice(0, i);
    const from = to.dose.amount ? earlier.reverse().find(s => s.dose.amount) : earlier.pop();
    if (!from || !from.dose.amount !== !to.dose.amount || isSameDose(from.dose, to.dose)) return [];
    if (item.key === medicineKey(FORMULA) && Math.min(from.days, to.days) < STEADY_FORMULA_DAYS) return [];
    return [{ date: to.start, from, to }];
  }).reverse();
}

const compareState = { items: {}, moment: "first", days: "30", stat: "bm", change: "" };

// "What changed?" panel between the calendar and the introduced log
function renderIntroCompare(mode, history, introduced, records) {
  const panel = document.getElementById("intro-compare");
  if (!panel) return;
  panel.classList.remove("hidden");
  const word = INTRO_WORDS[mode].toLowerCase();
  if (mode === "medicine") history = withOwnSections(history, records);
  else if (compareState.moment === "dose") compareState.moment = "first"; // only medicines have dosages

  if (!history.length) {
    panel.innerHTML = `<h4>What changed?</h4><p class="compare-note">Once a ${word} is logged, you can compare the days before and after it here.</p>`;
    return;
  }

  panel.innerHTML = `
    <h4>What changed?</h4>
    <p class="compare-intro">See how the days before compare with the days after.</p>
    <div class="compare-controls">
      <label>${INTRO_WORDS[mode]}<select id="compare-item"></select></label>
      <label>What happened
        <select id="compare-moment">
          <option value="first">First taken</option>
          <option value="last">Last taken or stopped</option>
          ${mode === "medicine" ? '<option value="dose">Dosage changed</option>' : ""}
        </select>
      </label>
      <label id="compare-change-label" class="hidden">Which dosage change<select id="compare-change"></select></label>
      <label>Days to compare
        <select id="compare-days">
          <option value="3">3 days</option>
          <option value="7">7 days</option>
          <option value="14">14 days</option>
          <option value="30">30 days</option>
          <option value="90">90 days</option>
          <option value="all">All logged days</option>
        </select>
      </label>
      <label>What to look at
        <select id="compare-stat">
          ${Object.entries(COMPARE_STATS).filter(([, stat]) => !stat.partOf).map(([id, stat]) => `<option value="${id}">${stat.menuLabel || stat.label}</option>`).join("")}
          <option value="all">Everything</option>
        </select>
      </label>
    </div>
    <div id="compare-result" aria-live="polite"></div>
  `;

  // New items first in the list, then everything else that has been logged
  const newKeys = new Set(Object.keys(introduced).map(name => name.toLowerCase()));
  const byNewest = [...history].sort((a, b) => b.dates[0].localeCompare(a.dates[0]) || a.name.localeCompare(b.name));
  const groups = [
    [`New ${word}s`, byNewest.filter(item => newKeys.has(item.key))],
    [`Other ${word}s`, byNewest.filter(item => !newKeys.has(item.key) && !item.ownSection)],
    ["Enteragram and formula", byNewest.filter(item => !newKeys.has(item.key) && item.ownSection)]
  ].filter(([, items]) => items.length);

  const itemSelect = panel.querySelector("#compare-item");
  groups.forEach(([label, items]) => {
    const group = document.createElement("optgroup");
    group.label = label;
    items.forEach(item => group.append(new Option(item.name, item.key)));
    itemSelect.append(group);
  });
  if (!history.some(item => item.key === compareState.items[mode])) {
    compareState.items[mode] = groups[0][1][0].key;
  }

  const momentSelect = panel.querySelector("#compare-moment");
  const daysSelect = panel.querySelector("#compare-days");
  const statSelect = panel.querySelector("#compare-stat");
  itemSelect.value = compareState.items[mode];
  momentSelect.value = compareState.moment;
  daysSelect.value = compareState.days;
  statSelect.value = compareState.stat;

  const update = () => {
    compareState.items[mode] = itemSelect.value;
    compareState.moment = momentSelect.value;
    compareState.days = daysSelect.value;
    compareState.stat = statSelect.value;
    const item = history.find(item => item.key === itemSelect.value);
    const resultEl = panel.querySelector("#compare-result");

    const changes = compareState.moment === "dose" ? getDoseChanges(item, records) : [];
    panel.querySelector("#compare-change-label").classList.toggle("hidden", !changes.length);
    if (compareState.moment === "dose") {
      if (!changes.length) {
        showNoDoseChange(resultEl, item, history, records);
        return;
      }
      changeSelect.replaceChildren(...changes.map(change =>
        new Option(`${formatDose(change.from.dose)} → ${formatDose(change.to.dose)} (${formatAvgDate(change.date)})`, `${item.key}|${change.date}`)));
      changeSelect.value = compareState.change;
      if (!changeSelect.value) changeSelect.selectedIndex = 0;
      compareState.change = changeSelect.value;
      showComparison(resultEl, item, records, { change: changes[changeSelect.selectedIndex] });
      return;
    }

    const hasStopped = mode === "medicine" && isMedicineStopped(item, records);
    showComparison(resultEl, item, records, { hasStopped });
  };
  const changeSelect = panel.querySelector("#compare-change");
  changeSelect.addEventListener("change", () => {
    compareState.change = changeSelect.value;
    update();
  });
  [itemSelect, momentSelect, daysSelect, statSelect].forEach(el => el.addEventListener("change", update));
  update();
}

function showNoDoseChange(resultEl, item, history, records) {
  const doses = getDailyDoses(item.key, records).map(([, dose]) => dose);
  const known = doses.filter(dose => dose.amount).pop() || doses.pop();
  const others = history.filter(other => other.key !== item.key && getDoseChanges(other, records).length).map(other => other.name);
  resultEl.replaceChildren(...[
    `No dosage change found for ${item.name}.${known ? ` Latest dosage: ${formatDose(known)}.` : ""}`,
    others.length ? `These have a dosage change: ${others.join(", ")}.` : "",
    item.key === medicineKey(FORMULA)
      ? `For formula, a change counts once the daily scoops stay the same for ${STEADY_FORMULA_DAYS} days, both before and after it.`
      : "Dosages come from the Dosage box, an amount typed with the name, or how many times it was logged that day."
  ].filter(Boolean).map(text => {
    const p = document.createElement("p");
    p.className = "compare-note";
    p.textContent = text;
    return p;
  }));
}

// Before/After bars. rows: [{ label, before, after }], where null means nothing recorded.
// The label says what the bars measure, and format turns a value into the text beside its bar.
function createCompareGraph(rows, max, format, sides = [{ side: "Before", color: "before" }, { side: "After", color: "after" }]) {
  const graph = document.createElement("div");
  graph.className = "compare-graph";
  rows.forEach(row => {
    const group = document.createElement("div");
    group.className = "compare-group";
    const label = document.createElement("div");
    label.className = "compare-group-label";
    label.textContent = row.label;
    group.append(label);

    [[sides[0], row.before], [sides[1], row.after]].forEach(([{ side, color }, value]) => {
      const line = document.createElement("div");
      line.className = "compare-line";
      const name = document.createElement("span");
      name.textContent = side;
      const track = document.createElement("div");
      track.className = "compare-track";
      const bar = document.createElement("div");
      bar.className = `compare-bar ${color}`;
      bar.style.setProperty("--share", value && max ? value / max : 0);
      const number = document.createElement("span");
      number.textContent = value === null ? "Nothing recorded" : format(value);
      if (value) track.append(bar);
      track.append(number);
      line.append(name, track);
      group.append(line);
    });
    graph.append(group);
  });
  return graph;
}

// Which days each color stands for
function createCompareKey(sides) {
  const key = document.createElement("div");
  key.className = "compare-key";
  sides.forEach(({ side, text, period, color = side.toLowerCase() }) => {
    const swatch = document.createElement("span");
    swatch.className = `compare-swatch ${color}`;
    const words = document.createElement("div");
    const name = document.createElement("strong");
    name.textContent = side;
    words.append(name, `: ${text}`);
    if (period) {
      const dates = document.createElement("div");
      dates.className = "compare-dates";
      dates.textContent = period.start === period.end ? formatAvgDate(period.start)
        : `${formatAvgDate(period.start)} – ${formatAvgDate(period.end)}`;
      words.append(dates);
    }
    key.append(swatch, words);
  });
  return key;
}

function showComparison(resultEl, item, records, { hasStopped = false, change = null } = {}) {
  resultEl.innerHTML = "";
  const addNote = (text, className = "compare-note") => {
    const p = document.createElement("p");
    p.className = className;
    p.textContent = text;
    resultEl.append(p);
  };

  const logDates = [...new Set(records.map(r => (r.data || r).date).filter(Boolean))].sort();
  const firstLog = logDates[0];
  const lastLog = logDates[logDates.length - 1];
  const stopped = compareState.moment === "last";
  const date = change ? change.date : stopped ? item.dates[item.dates.length - 1] : item.dates[0];

  if (!change && !stopped && date === firstLog) {
    addNote(`${item.name} is already in the first log (${formatAvgDate(date)}), so there are no earlier days to compare with.`);
    return;
  }
  if (stopped && date === lastLog) {
    addNote(`${item.name} was last taken on the day of the most recent log (${formatAvgDate(date)}), so there are no later days to compare yet.`);
    return;
  }

  // The first day taken belongs to "after"; the last day taken belongs to "before"
  const beforeEnd = stopped ? date : shiftDate(date, -1);
  const afterStart = shiftDate(beforeEnd, 1);
  const span = compareState.days === "all" ? null : Number(compareState.days);
  let before = { start: span ? shiftDate(beforeEnd, 1 - span) : firstLog, end: beforeEnd };
  let after = { start: afterStart, end: span ? shiftDate(afterStart, span - 1) : lastLog };
  if (change) {
    // The last days on the old dose against the first days on the new one, equally many of each
    const { from, to } = change;
    const days = Math.min(span || Infinity, countDays(from.start, from.end), countDays(to.start, to.end));
    before = { start: shiftDate(from.end, 1 - days), end: from.end };
    after = { start: to.start, end: shiftDate(to.start, days - 1) };
  }
  // Never reach past the first or last log
  if (before.start < firstLog) before.start = firstLog;
  if (after.end > lastLog) after.end = lastLog;

  const plural = n => `${n} day${n === 1 ? "" : "s"}`;
  const countLogged = period => logDates.filter(d => d >= period.start && d <= period.end).length;
  const beforeDays = countDays(before.start, before.end);
  const afterDays = countDays(after.start, after.end);
  const beforeLogged = countLogged(before);
  const afterLogged = countLogged(after);

  // "Stopped" is only said of a medicine that really was; anything else was just last taken then
  let event, since, beforeText, afterText;
  if (change) {
    const from = formatDose(change.from.dose);
    const to = formatDose(change.to.dose);
    event = `changed from ${from} to ${to}`;
    since = `after changing to ${to}`;
    beforeText = `last ${plural(beforeDays)} on ${from}`;
    afterText = `first ${plural(afterDays)} on ${to}`;
  } else if (stopped) {
    event = hasStopped ? "was stopped, last taken" : "was last taken";
    since = hasStopped ? `after stopping ${item.name}` : `after ${item.name} was last taken`;
    beforeText = `${plural(beforeDays)}, up to the last day it was taken`;
    afterText = `${plural(afterDays)} after that`;
  } else {
    event = "was first taken";
    since = `after starting ${item.name}`;
    beforeText = `${plural(beforeDays)} before it was first taken`;
    afterText = `${plural(afterDays)}, from the first day it was taken`;
  }

  const showAll = compareState.stat === "all";
  const ids = Object.keys(COMPARE_STATS).filter(id => showAll || id === compareState.stat || COMPARE_STATS[id].partOf === compareState.stat);
  const addTitle = (text, subtitleText) => {
    const title = document.createElement("h5");
    title.className = "compare-title";
    title.append(text);
    if (subtitleText) {
      const subtitle = document.createElement("span");
      subtitle.textContent = subtitleText;
      title.append(" ", subtitle);
    }
    resultEl.append(title);
  };
  addTitle(showAll ? "Everything" : COMPARE_STATS[ids[0]].menuLabel || COMPARE_STATS[ids[0]].label,
    `(before and after ${item.name} ${event} on ${formatAvgDate(date)})`);
  resultEl.append(createCompareKey([
    { side: "Before", text: beforeText, period: before },
    { side: "After", text: afterText, period: after }
  ]));
  if (change && span && beforeDays < span) {
    addNote(`Only ${plural(beforeDays)} on one of these dosages, so both sides use ${beforeDays}.`);
  }

  // A sentence based on a day or two shouldn't look like a real result
  const fewest = Math.min(beforeLogged, afterLogged);
  if (fewest < 3) {
    addNote(`Too early to tell: only ${plural(fewest)} logged ${beforeLogged <= afterLogged ? "before" : "after"}.`, "compare-caution");
  } else if (Math.abs(beforeLogged / beforeDays - afterLogged / afterDays) > 0.25 && ids.some(id => !COMPARE_STATS[id].rating && !COMPARE_STATS[id].kinds?.share)) {
    addNote("One side has many more days without a log, which can make its averages look lower than they were.", "compare-caution");
  }

  const exact = n => String(Math.round(n * 100) / 100);
  const describeChange = (from, to, unit = "") => {
    const diff = Math.round((to - from) * 100) / 100;
    return diff === 0 ? "No change" : `${diff > 0 ? "▲ +" : "▼ −"}${Math.abs(diff)}${unit}`;
  };

  const addDetails = (rows, note) => {
    const details = document.createElement("details");
    details.className = "compare-numbers";
    details.innerHTML = `<summary>More details</summary>
      <table class="compare-table">
        <thead><tr><td></td><th scope="col">Before</th><th scope="col">After</th><th scope="col">Change</th></tr></thead>
        <tbody>${rows.map(([label, ...cells]) =>
          `<tr><th scope="row">${escapeHtml(label)}</th>${cells.map(text => `<td>${text}</td>`).join("")}</tr>`).join("")}</tbody>
      </table>
      ${note ? `<p class="compare-note">${note}</p>` : ""}`;
    resultEl.append(details);
  };
  const loggedRow = ["Days with a log", `${beforeLogged} of ${beforeDays}`, `${afterLogged} of ${afterDays}`, ""];
  const averageNote = "The average counts days without an entry as 0. Most and least only use logged days.";
  const missingText = (hasBefore, hasAfter) => !hasBefore ? "Nothing recorded before, so there is nothing to compare with."
    : !hasAfter ? "Nothing recorded after, so there is nothing to compare yet." : "";
  const totalRows = (a, b, names) => ["average", "highest", "lowest"].map((key, i) =>
    [names[i], a ? exact(a[key]) : "–", b ? exact(b[key]) : "–", a && b ? describeChange(a[key], b[key]) : "–"]);

  // Pain, mood, behavior and color: which kinds became more or less common
  const showKinds = (stat) => {
    const { kinds } = stat;
    const a = summarizeKinds(kinds, records, before);
    const b = summarizeKinds(kinds, records, after);
    const hidden = new Set((kinds.detailsOnly || []).map(name => name.toLowerCase()));
    const countOf = (side, key) => side.counts.get(key)?.count || 0;
    const valueOf = (side, key) => kinds.share ? (side.total ? countOf(side, key) / side.total * 100 : null)
      : (side.hasLogs ? countOf(side, key) / side.days : null);

    const names = new Map([...(kinds.fixed || []), ...(kinds.detailsOnly || [])].map(name => [name.toLowerCase(), name]));
    const extra = new Map([...a.counts, ...b.counts].filter(([key]) => !names.has(key)).map(([key, kind]) => [key, kind.name]));
    const common = key => (valueOf(a, key) || 0) + (valueOf(b, key) || 0);
    [...extra].sort(([x], [y]) => common(y) - common(x)).forEach(([key, name]) => names.set(key, name));

    if (!a.total && !b.total) {
      addNote(`${stat.none} before or after.`, "compare-summary");
    } else {
      const shown = [...names.keys()].filter(key => !hidden.has(key)).slice(0, 6);
      const highest = Math.max(...shown.flatMap(key => [valueOf(a, key) || 0, valueOf(b, key) || 0]));
      const places = kinds.share ? 1 : highest < 1 ? 100 : 10;
      const round = n => Math.round(n * places) / places;
      const changes = shown.map(key => [key, round(valueOf(b, key) || 0) - round(valueOf(a, key) || 0)])
        .sort(([, x], [, y]) => Math.abs(y) - Math.abs(x));
      const list = wanted => changes.filter(([, diff]) => wanted(diff)).slice(0, 2)
        .map(([key]) => kinds.keepCase ? names.get(key) : key).join(" and ");
      const more = list(diff => diff > 0);
      const less = list(diff => diff < 0);
      const summary = [more && `more ${more}`, less && `less ${less}`].filter(Boolean).join(", ") || "about the same";
      const missing = kinds.share ? missingText(a.total, b.total) : missingText(a.hasLogs, b.hasLogs);
      addNote(missing || `${capitalize(summary)} ${since}.`, "compare-summary");
      addNote(kinds.what);
      resultEl.append(createCompareGraph(shown.map(key => ({ label: names.get(key), before: valueOf(a, key), after: valueOf(b, key) })),
        kinds.share ? 100 : highest, value => `${round(value)}${kinds.share ? "%" : ""}`));
      const left = names.size - hidden.size - shown.length;
      if (left > 0) addNote(`${left} less common ${left === 1 ? "one is" : "ones are"} under More details.`);
    }

    const cell = (side, key) => {
      const value = valueOf(side, key);
      return value === null ? "–" : `${countOf(side, key)} (${kinds.share ? `${Math.round(value)}%` : `${exact(value)} a day`})`;
    };
    const change = key => {
      const [from, to] = [valueOf(a, key), valueOf(b, key)];
      if (from === null || to === null) return "–";
      return kinds.share ? describeChange(Math.round(from), Math.round(to), "%") : describeChange(from, to);
    };
    addDetails([
      ...[...names].map(([key, name]) => [name, hidden.has(key) && !kinds.share ? String(countOf(a, key)) : cell(a, key),
        hidden.has(key) && !kinds.share ? String(countOf(b, key)) : cell(b, key), hidden.has(key) ? "" : change(key)]),
      ...(stat.count ? totalRows(summarizeStat(stat, records, before), summarizeStat(stat, records, after),
        [`All ${stat.noun[1]} per day`, "Most in one day", "Least in one day"]) : []),
      loggedRow
    ], stat.count ? averageNote : "");
  };

  ids.forEach(id => {
    const stat = COMPARE_STATS[id];
    if (ids.length > 1) addTitle(stat.label);
    if (stat.kinds) {
      showKinds(stat);
      return;
    }

    const a = summarizeStat(stat, records, before);
    const b = summarizeStat(stat, records, after);
    const addSummary = text => addNote(text, "compare-summary");

    if (!a && !b) {
      addSummary("Nothing recorded before or after.");
      return;
    }
    if (a?.highest === 0 && b?.highest === 0) {
      addSummary(`No ${stat.noun[1]} before or after.`);
      return;
    }

    // The main point in one sentence, then the bars it comes from
    const missing = missingText(a, b);
    if (stat.groups) {
      const normal = stat.groups.findIndex(([label]) => /^normal/i.test(label));
      const [from, to] = [a?.groups[normal].percent, b?.groups[normal].percent];
      // Hard turning into loose matters too, even when just as many were normal
      const looser = (b?.groups[normal + 1].percent || 0) - (a?.groups[normal + 1].percent || 0);
      addSummary(missing || (from === to ? (Math.abs(looser) > 1
        ? `${looser > 0 ? "More loose, less hard" : "More hard, less loose"} bowel movements ${since}.`
        : `Normal bowel movements stayed at ${from}% ${since}.`)
        : `Normal bowel movements went ${to > from ? "up" : "down"} from ${from}% to ${to}% ${since}.`));
      addNote("How many out of all bowel movements were each kind:");
      resultEl.append(createCompareGraph(stat.groups.map(([label], i) => ({
        label,
        before: a ? a.groups[i].percent : null,
        after: b ? b.groups[i].percent : null
      })), 100, value => `${value}%`));
    } else {
      const highest = Math.max(a?.average || 0, b?.average || 0);
      const places = highest < 1 ? 100 : 10;
      const round = n => Math.round(n * places) / places;
      const diff = a && b ? Math.round((round(b.average) - round(a.average)) * 100) / 100 : 0;
      addSummary(missing || (diff === 0 ? `About the same ${since}.`
        : `${Math.abs(diff)} ${diff > 0 ? "more" : "fewer"} ${stat.noun[Math.abs(diff) === 1 ? 0 : 1]} a day ${since}.`));
      resultEl.append(createCompareGraph([{
        label: `Average ${stat.noun[1]} per day`,
        before: a ? a.average : null,
        after: b ? b.average : null
      }], highest, value => String(round(value))));
    }

    const groupCell = group => group ? `${group.count} (${group.percent}%)` : "–";
    addDetails([
      ...totalRows(a, b, stat.rating ? ["Average type (1-7)", "Highest type", "Lowest type"] : ["Average per day", "Most in one day", "Least in one day"]),
      ...(stat.groups || []).map(([label], i) =>
        [label, groupCell(a?.groups[i]), groupCell(b?.groups[i]), a && b ? describeChange(a.groups[i].percent, b.groups[i].percent, "%") : "–"]),
      loggedRow
    ], stat.rating ? "" : averageNote);
  });

  addNote("This shows what changed around the same time, not what caused it.");
}

// ---------- View Correlations ----------
// A "factor" is one thing that can be compared, with one value per logged day:
// { id, label, group, family, name, yesNo, noun, values: Map(date -> number) }
// A date missing from values means it isn't known for that day, so the day is skipped.
// "family" marks factors that measure the same thing, such as all pain and severe pain.

const RESULT_FAMILIES = ["bm", "pain", "mood", "behavior", "summary", "sleep"];
const MIN_CORRELATION_DAYS = 5; // on each side, before a link is called one

// Listed first in the menus; the finer details of each come after, in their own groups
const MAIN_FACTORS = ["pain", "behavior", "bm", "sleep", "soup", "solid", "formula", "water", "walk", "food:new", "enzyme:new", "medicine:new"];

const DEFAULT_CORRELATION = {
  cause: "pain", results: ["behavior"], lag: "0", split: "auto", threshold: "",
  days: "all", only: "", measure: "average", show: "bars", optionsOpen: false
};
let correlationState = { ...DEFAULT_CORRELATION, results: [...DEFAULT_CORRELATION.results] };
let correlationCache = { records: null, groups: null, data: null };

// Every factor found in the logs. Working them out takes a moment, so they are kept until the logs change.
function getCorrelationData(records) {
  if (correlationCache.records !== records || correlationCache.groups !== medicineGroups) {
    correlationCache = { records, groups: medicineGroups, data: buildCorrelationData(records) };
  }
  return correlationCache.data;
}

function buildCorrelationData(records) {
  const byDate = new Map();
  records.map(r => r.data || r).filter(log => log.date).forEach(log => {
    byDate.set(log.date, [...(byDate.get(log.date) || []), log]);
  });
  const days = [...byDate.keys()].sort();
  const factors = new Map();

  const add = (factor, valueOf) => {
    const values = new Map();
    days.forEach(date => {
      const value = valueOf(byDate.get(date), date);
      if (value !== null && value !== undefined && !Number.isNaN(value)) values.set(date, value);
    });
    if (values.size) factors.set(factor.id, { ...factor, values });
  };
  // One factor for each kind of entry. unknownIfNone: a day with no entries at all is skipped, not 0.
  const addKinds = (list, fixed, toFactor, { unknownIfNone = false } = {}) => {
    const entries = new Map(days.map(date => [date, byDate.get(date).flatMap(list)]));
    const names = new Map(fixed.map(name => [name.toLowerCase(), name]));
    [...entries.values()].flat().forEach(name => {
      if (!names.has(name.toLowerCase())) names.set(name.toLowerCase(), capitalize(name));
    });
    names.forEach((name, key) => add(toFactor(name, key), (logs, date) => {
      const all = entries.get(date);
      return unknownIfNone && !all.length ? null : all.filter(entry => entry.toLowerCase() === key).length;
    }));
  };

  // Bowel movements
  const bmsOf = log => entriesOf(log.bowelMovements).filter(b => b.type && b.type !== "No BM");
  const bm = { group: "Bowel movement details", family: "bm" };
  add({ ...bm, id: "bm", label: "Bowel movements", name: "bowel movements", noun: "bowel movements" },
    logs => logs.flatMap(bmsOf).length);
  BM_TYPE_GROUPS.forEach(([label, from, to]) => {
    const name = `${label.split(" ")[0].toLowerCase()} bowel movements`;
    add({ ...bm, id: `bm:${label.split(" ")[0].toLowerCase()}`, label: `${capitalize(name)} ${label.slice(label.indexOf("("))}`, name, noun: name },
      logs => logs.flatMap(bmsOf).filter(b => parseFloat(b.type) >= from && parseFloat(b.type) <= to).length);
  });
  add({ ...bm, id: "bm:type", label: "Bowel movement type, average (1 hard to 7 loose)", name: "bowel movement type", noun: "average type", rating: true, phrase: more => `${more ? "looser" : "harder"} bowel movements` }, logs => {
    const types = logs.flatMap(bmsOf).map(b => parseFloat(b.type)).filter(n => !Number.isNaN(n));
    return types.length ? types.reduce((sum, n) => sum + n, 0) / types.length : null;
  });
  add({ ...bm, id: "bm:none", label: "No bowel movement that day", name: "no bowel movement", yesNo: true, withText: "days with no bowel movement", withoutText: "days with a bowel movement", phrase: more => `days with no bowel movement ${more ? "more" : "less"} often` },
    logs => logs.flatMap(bmsOf).length ? 0 : 1);
  addKinds(log => bmsOf(log).map(b => textOf(b, "color")).filter(Boolean), [], (name, key) =>
    ({ ...bm, id: `bm:color:${key}`, label: `${name} bowel movements (color)`, name: `${key} bowel movements`, noun: `${key} bowel movements` }), { unknownIfNone: true });
  const sizes = { S: "Small", M: "Medium", L: "Large" };
  addKinds(log => bmsOf(log).map(b => sizes[b.amount]).filter(Boolean), [], (name, key) =>
    ({ ...bm, id: `bm:size:${key}`, label: `${name} bowel movements (size)`, name: `${key} bowel movements`, noun: `${key} bowel movements` }), { unknownIfNone: true });

  // Pain, mood, behavior and how the day went
  const pain = { group: "Pain levels", family: "pain" };
  add({ ...pain, id: "pain", label: "Pain", name: "pain", noun: "pain logs" },
    logs => logs.flatMap(painLevelsOf).filter(level => level !== "No pain").length);
  addKinds(log => painLevelsOf(log).filter(level => level !== "No pain"), ["Minor pain", "Medium pain", "Severe pain"], (name, key) =>
    ({ ...pain, id: `pain:${key}`, label: name, name: key, noun: `${key} logs` }));
  addKinds(COMPARE_STATS.mood.kinds.list, COMPARE_STATS.mood.kinds.fixed, (name, key) =>
    ({ group: "Mood", family: "mood", id: `mood:${key}`, label: `${name} mood`, name: `${name} mood`, noun: `${name} logs` }), { unknownIfNone: true });
  const behavior = { group: "Each behavior", family: "behavior" };
  add({ ...behavior, id: "behavior", label: "Behaviors", name: "behaviors", noun: "behavior logs" }, logs => logs.flatMap(behaviorsOf).length);
  addKinds(behaviorsOf, [], (name, key) => ({ ...behavior, id: `behavior:${key}`, label: name, name: key, noun: `${key} logs` }));
  const summariesOf = log => [cleanItemName(log.daySummaryStatus || log.daySummary || log.summary)].filter(Boolean);
  addKinds(summariesOf, [], (name, key) => ({
    group: "Day summary", family: "summary", id: `summary:${key}`, label: `Day rated ${name}`, name: `days rated ${name}`, yesNo: true,
    withText: `days rated ${name}`, withoutText: `days not rated ${name}`, phrase: more => `days rated ${name} ${more ? "more" : "less"} often`
  }), { unknownIfNone: true });

  // Food and drink, sleep and walking
  const drinks = "Food and drink";
  const totalsOf = view => { const totals = getAllDailyTotals(view, records); return (logs, date) => totals[date]; };
  const formula = totalsOf("formula");
  const water = totalsOf("water");
  add({ group: drinks, family: "formula", id: "formula", label: "Formula (scoops)", name: "formula", noun: "scoops of formula" }, (logs, date) => formula(logs, date) || 0);
  add({ group: drinks, family: "water", id: "water", label: "Water (cups)", name: "water", noun: "cups of water" }, (logs, date) => water(logs, date) || 0);
  add({ group: drinks, family: "soup", id: "soup", label: "Soup", name: "soup", noun: "soups" },
    logs => logs.flatMap(log => entriesOf(log.soups)).filter(soup => entriesOf(soup.ingredients).length || soup.name).length);
  const solidDays = getSolidFoodDays(records);
  add({ group: drinks, family: "solid", id: "solid", label: "Solid food", name: "solid food", yesNo: true }, (logs, date) => solidDays.has(date) ? 1 : 0);
  add({ group: "Sleep and activity", family: "sleep", id: "sleep", label: "Sleep (hours)", name: "sleep", noun: "hours of sleep", amount: true }, totalsOf("sleep"));
  add({ group: "Sleep and activity", family: "walk", id: "walk", label: "Walking (minutes)", name: "walking", noun: "minutes of walking", amount: true }, totalsOf("walk"));
  addKinds(log => [...new Set(entriesOf(log.activities).map(activity => textOf(activity, "name", "activity")).filter(Boolean))], [], (name, key) =>
    ({ group: "Activities", family: `activity:${key}`, id: `activity:${key}`, label: name, name, yesNo: true }));

  // Each food, enzyme and medicine, and days when a new one was tried
  [["food", "Foods"], ["enzyme", "Enzymes"], ["medicine", "Medicines"]].forEach(([mode, group]) => {
    let history = getItemHistory(mode, records);
    if (mode === "medicine") history = withOwnSections(history, records).filter(item => !(item.ownSection && item.name === FORMULA));

    const firstDays = new Set(history.map(item => item.dates[0]).filter(date => date !== days[0]));
    if (firstDays.size) {
      add({ group, family: `${mode}:new`, id: `${mode}:new`, label: `Any new ${mode} tried`, name: `a new ${mode}`, yesNo: true, withText: `days a new ${mode} was tried`, withoutText: `days without a new ${mode}`, phrase: more => `new ${mode}s ${more ? "more" : "less"} often` },
        (logs, date) => firstDays.has(date) ? 1 : 0);
    }

    [...history].sort((a, b) => a.name.localeCompare(b.name)).forEach(item => {
      const had = new Set(item.dates);
      const family = `${mode}:${item.key}`;
      add({ group, family, id: `${mode}:item:${item.key}`, label: item.name, name: item.name, yesNo: true }, (logs, date) => had.has(date) ? 1 : 0);
      if (mode === "medicine") addDosageFactor(item, family);
    });
  });

  // The amount taken, on days it was taken. A blank amount means the same as last time, like in "What changed?".
  function addDosageFactor(item, family) {
    const doses = getDailyDoses(item.key, records);
    const known = doses.filter(([, dose]) => dose.amount?.count !== undefined);
    const units = new Map();
    known.forEach(([, { amount }]) => { if (amount.unit) units.set(amount.unit, (units.get(amount.unit) || 0) + 1); });
    const unit = [...units].sort((a, b) => b[1] - a[1])[0]?.[0] || "";
    const amounts = new Map();
    let last = null;
    doses.forEach(([date, dose]) => {
      if (dose.amount) last = dose.amount.count !== undefined && (!dose.amount.unit || dose.amount.unit === unit) ? dose : null;
      else if (last && last.times !== dose.times) last = null;
      if (last) amounts.set(date, last.amount.count);
    });
    const factor = { group: "Medicine dosages", family, id: `dose:${item.key}`, name: `${item.name} dosage`, amount: true, phrase: more => `${more ? "higher" : "lower"} ${item.name} dosage` };
    if (new Set(amounts.values()).size > 1) {
      const plural = formatDose({ times: 1, amount: { count: 2, unit } }).replace(/^2 ?/, "").replace(/ ?a day$/, "");
      add({ ...factor, label: `${item.name} dosage${plural ? ` (${plural} a day)` : " a day"}`, noun: plural ? `${plural} of ${item.name}` : item.name }, (logs, date) => amounts.get(date));
    } else if (!known.length && new Set(doses.map(([, dose]) => dose.times)).size > 1) {
      const times = new Map(doses.map(([date, dose]) => [date, dose.times]));
      add({ ...factor, label: `${item.name} (times a day)`, noun: `doses of ${item.name}` }, (logs, date) => times.get(date));
    }
  }

  return { days, factors };
}

const averageOf = list => list.reduce((sum, n) => sum + n, 0) / list.length;

// How closely two lists of numbers move together, from -1 to 1
function correlate(xs, ys) {
  const [mx, my] = [averageOf(xs), averageOf(ys)];
  let xy = 0, xx = 0, yy = 0;
  xs.forEach((x, i) => {
    xy += (x - mx) * (ys[i] - my);
    xx += (x - mx) ** 2;
    yy += (ys[i] - my) ** 2;
  });
  return xx && yy ? Math.max(-1, Math.min(1, xy / Math.sqrt(xx * yy))) : 0;
}

// Splits the days in two by the first factor. Returns null if every day was the same.
function splitCorrelationDays(factor, pairs, { split, threshold }) {
  const { name, noun } = factor;
  if (factor.yesNo && split === "since") {
    const first = [...factor.values].find(([, value]) => value > 0)?.[0];
    return { sides: ["Before", "After"], isHigh: pair => pair.date >= first, grouped: true, since: true,
      low: `days before ${name} was first logged`, high: `days since ${name} was first logged` };
  }
  const withIt = { sides: ["Without", "With"], isHigh: pair => pair.x > 0,
    low: factor.withoutText || `days without ${name}`, high: factor.withText || `days with ${name}` };
  if (factor.yesNo) return withIt;

  if (split === "custom" && threshold !== "" && Number.isFinite(Number(threshold))) {
    const limit = Number(threshold);
    return { sides: ["Below", "At least"], isHigh: pair => pair.x >= limit, grouped: true,
      low: factor.rating ? `days with an ${noun} below ${limit}` : `days with less than ${limit} ${noun}`,
      high: factor.rating ? `days with an ${noun} of at least ${limit}` : `days with at least ${limit} ${noun}` };
  }

  const values = pairs.map(pair => pair.x).sort((a, b) => a - b);
  if (!values.length || values[0] === values[values.length - 1]) return null;
  const middle = values[Math.floor((values.length - 1) / 2)];
  if (!factor.amount && !factor.rating && values[0] === 0 && (middle === 0 || values.filter(v => v === 0).length >= values.length / 4)) return withIt;

  const above = values.some(v => v > middle);
  const shown = Math.round(middle * 100) / 100;
  if (above) {
    return { sides: ["Lower", "Higher"], isHigh: pair => pair.x > middle,
      low: factor.rating ? `days with an ${noun} of ${shown} or lower` : `days with ${shown} ${noun} or less`,
      high: factor.rating ? `days with an ${noun} above ${shown}` : `days with more than ${shown} ${noun}` };
  }
  return { sides: ["Lower", "Higher"], isHigh: pair => pair.x >= middle,
    low: factor.rating ? `days with an ${noun} below ${shown}` : `days with less than ${shown} ${noun}`,
    high: factor.rating ? `days with an ${noun} of at least ${shown}` : `days with at least ${shown} ${noun}` };
}

// Compares two factors over the chosen days
function analyzeCorrelation(cause, result, data, options) {
  const lag = cause.yesNo && options.split === "since" ? 0 : Number(options.lag) || 0;
  const share = result.yesNo || (options.measure === "share" && !result.amount && !result.rating);
  const pairs = [];
  options.dates.forEach(date => {
    const x = cause.values.get(date);
    const resultDate = lag ? shiftDate(date, lag) : date;
    const y = result.values.get(resultDate);
    if (x !== undefined && y !== undefined) pairs.push({ date, resultDate, x, y: share ? (y > 0 ? 1 : 0) : y });
  });

  const split = splitCorrelationDays(cause, pairs, options);
  if (!split) return { cause, result, lag, share, pairs, status: pairs.length ? "same" : "early", low: [], high: [] };
  pairs.forEach(pair => { pair.isHigh = split.isHigh(pair); });
  const low = pairs.filter(pair => !pair.isHigh);
  const high = pairs.filter(pair => pair.isHigh);
  const analysis = { cause, result, lag, share, pairs, split, low, high, score: 0, status: "none",
    lowAverage: low.length ? averageOf(low.map(pair => pair.y)) : null,
    highAverage: high.length ? averageOf(high.map(pair => pair.y)) : null };
  if (Math.min(low.length, high.length) < MIN_CORRELATION_DAYS) return { ...analysis, status: "early" };

  // Yes/no and hand-picked splits compare the two groups; otherwise the actual amounts are used
  const xs = pairs.map(pair => cause.yesNo || split.grouped ? Number(pair.isHigh) : pair.x);
  const ys = pairs.map(pair => pair.y);
  const score = correlate(xs, ys);

  // Days next to each other are often alike, so a long streak is worth less than its number of days
  const alike = list => list.length > 2 ? correlate(list.slice(0, -1), list.slice(1)) : 0;
  const repeat = Math.max(0, alike(xs) * alike(ys));
  const worth = Math.max(3, pairs.length * (1 - repeat) / (1 + repeat));
  const certainty = Math.abs(score) * Math.sqrt((worth - 2) / Math.max(1e-9, 1 - score * score));

  const more = analysis.highAverage > analysis.lowAverage;
  const sameDirection = score !== 0 && (score > 0) === more && analysis.highAverage !== analysis.lowAverage;
  if (worth < MIN_CORRELATION_DAYS && Math.abs(score) >= 0.3) Object.assign(analysis, { status: "once", regular: alike(xs) < 0 }); // a few long streaks, or steady back and forth
  else if (certainty >= 2 && sameDirection) analysis.status = "link";
  return { ...analysis, score, certainty, more };
}

const correlationWhen = ({ lag, split }) => split.since ? split.high.replace(/^days /, "")
  : lag === 0 ? `on ${split.high}` : `${lag === 1 ? "the day" : `${lag} days`} after ${split.high.replace(/^days/, "a day")}`;

function describeChange({ result, more }) {
  return result.phrase ? result.phrase(more) : result.yesNo ? `${result.name} ${more ? "more" : "less"} often` : `${more ? "more" : /(movements|behaviors)$/.test(result.name) ? "fewer" : "less"} ${result.name}`;
}

const describeCorrelation = analysis => `${capitalize(describeChange(analysis))} ${correlationWhen(analysis)}`;

function describeStrength(score) {
  const size = Math.abs(score);
  return size >= 0.5 ? "Strong link ●●●" : size >= 0.3 ? "Moderate link ●●○" : "Weak link ●○○";
}

const CORRELATION_NOTE = "A link means two things tend to happen together. It doesn't show that one causes the other.";

function renderCorrelations(records, startDate, endDate) {
  const panel = document.getElementById("correlations");
  if (!panel) return;
  panel.classList.remove("hidden");
  destroyCorrelationCharts(panel);
  const state = correlationState;
  const data = getCorrelationData(records);
  const { factors, days } = data;

  if (!days.length) {
    panel.innerHTML = `<h4>View Correlations</h4><p class="compare-note">Once there are saved logs, you can see here which things tend to go together.</p>`;
    return;
  }
  if (state.cause !== "any" && !factors.has(state.cause)) state.cause = DEFAULT_CORRELATION.cause;
  state.results = state.results.filter(id => id === "any" || factors.has(id));
  if (!state.results.length) state.results = [...DEFAULT_CORRELATION.results];
  if (state.only && !factors.has(state.only)) state.only = "";

  panel.innerHTML = `
    <h4>View Correlations</h4>
    <p class="compare-intro">Pick two things to see if they tend to go together.</p>
    <div id="correlation-examples" class="correlation-buttons" role="group" aria-label="Examples to try"></div>
    <div class="correlation-pick"><span>When this changes</span><select id="correlation-cause" aria-label="When this changes"></select></div>
    <div class="correlation-pick"><span>What happens to this?</span><div id="correlation-results"></div></div>
    <label class="correlation-pick"><span>Dates</span>
      <select id="correlation-days">
        <option value="all">All logged days</option>
        <option value="30">Last 30 days</option>
        <option value="90">Last 90 days</option>
        <option value="range">From / To dates at the top</option>
      </select>
    </label>
    <details class="compare-numbers" id="correlation-options">
      <summary>More options</summary>
      <div class="compare-controls">
        <label>When to look at the result
          <select id="correlation-lag">
            <option value="0">The same day</option>
            <option value="1">The next day</option>
            <option value="2">2 days later</option>
            <option value="3">3 days later</option>
            <option value="7">A week later</option>
          </select>
        </label>
        <label id="correlation-split-label">How to split the days<select id="correlation-split"></select></label>
        <label id="correlation-threshold-label">Compare days with at least<input type="number" id="correlation-threshold" min="0" step="any" inputmode="decimal" /></label>
        <label>How to measure the result
          <select id="correlation-measure">
            <option value="average">Average per day</option>
            <option value="share">How many days it happened</option>
          </select>
        </label>
        <label>Show as
          <select id="correlation-show">
            <option value="bars">Two bars</option>
            <option value="dots">A dot for each day</option>
            <option value="time">Day by day</option>
          </select>
        </label>
      </div>
      <div class="correlation-pick"><span>Only use days with</span><select id="correlation-only" aria-label="Only use days with"></select></div>
      <div class="correlation-buttons">
        <button type="button" id="correlation-add">+ Add another result</button>
        <button type="button" id="correlation-swap">⇅ Swap the two</button>
      </div>
    </details>
    <p id="correlation-using" class="compare-note hidden"></p>
    <div id="correlation-output" aria-live="polite"></div>
  `;
  const find = id => panel.querySelector(`#correlation-${id}`);

  const fillFactors = (select, first, wanted = () => true) => {
    select.append(new Option(first.text, first.value));
    const groups = new Map();
    const main = MAIN_FACTORS.map(id => factors.get(id)).filter(Boolean);
    [...main, ...[...factors.values()].filter(factor => !main.includes(factor))].forEach(factor => {
      if (!wanted(factor)) return;
      const name = main.includes(factor) ? "Most used" : factor.group;
      if (!groups.has(name)) {
        const group = document.createElement("optgroup");
        group.label = name;
        groups.set(name, group);
      }
      groups.get(name).append(new Option(factor.label, factor.id));
    });
    select.append(...groups.values());
  };
  const searchStyle = "border-radius: 4px; font-size: 0.9rem; border-color: var(--border-strong);";

  const causeSelect = find("cause");
  fillFactors(causeSelect, { text: "Anything (find the strongest links)", value: "any" });
  causeSelect.value = state.cause;
  const causeSearch = makeSelectSearchable(causeSelect, "Search what to compare...", searchStyle);

  const onlySelect = find("only");
  fillFactors(onlySelect, { text: "Anything (use every day)", value: "" }, factor => !factor.amount && !factor.rating);
  onlySelect.value = state.only;
  makeSelectSearchable(onlySelect, "Search...", searchStyle);

  const drawResults = () => {
    const list = find("results");
    list.replaceChildren(...state.results.map((id, i) => {
      const row = document.createElement("div");
      row.className = "correlation-result-row";
      const select = document.createElement("select");
      select.className = "correlation-result";
      select.setAttribute("aria-label", "What happens to this?");
      fillFactors(select, { text: "Any result (find the strongest links)", value: "any" });
      select.value = id;
      row.append(select);
      makeSelectSearchable(select, "Search what to compare...", searchStyle);
      select.addEventListener("change", () => {
        state.results[i] = select.value;
        // Looking for anything on both sides would only be a list of coincidences
        if (select.value === "any" && state.cause === "any") setCause(DEFAULT_CORRELATION.cause);
        update();
      });
      if (state.results.length > 1) {
        const remove = document.createElement("button");
        remove.type = "button";
        remove.textContent = "X";
        remove.setAttribute("aria-label", "Remove this result");
        remove.addEventListener("click", () => {
          state.results.splice(i, 1);
          drawResults();
          update();
        });
        row.append(remove);
      }
      return row;
    }));
    find("add").classList.toggle("hidden", state.results.length >= 4);
    find("swap").classList.toggle("hidden", state.results.length > 1);
  };
  const setCause = id => {
    state.cause = id;
    causeSelect.value = id;
    causeSearch.refresh();
    state.split = "auto";
    state.threshold = "";
    drawSplit();
  };

  const splitSelect = find("split");
  const thresholdInput = find("threshold");
  const drawSplit = () => {
    const cause = factors.get(state.cause);
    find("split-label").classList.toggle("hidden", !cause);
    if (cause) {
      splitSelect.replaceChildren(...(cause.yesNo
        ? [new Option("Days with it / without it", "auto"), new Option("After it first appeared / before", "since")]
        : [new Option("Automatic", "auto"), new Option("My own number", "custom")]));
      splitSelect.value = state.split;
      if (!splitSelect.value) splitSelect.value = state.split = "auto";
    }
    find("threshold-label").classList.toggle("hidden", !cause || state.split !== "custom");
    find("threshold-label").firstChild.textContent = `Compare days with at least this many ${cause?.noun || ""}`;
    thresholdInput.value = state.threshold;
  };

  const examples = getCorrelationExamples(data).map(({ cause, result, text }) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = text;
    button.addEventListener("click", () => {
      state.results = [result];
      setCause(cause);
      drawResults();
      update();
    });
    return { cause, result, button };
  });
  find("examples").append(...examples.map(example => example.button));
  find("examples").classList.toggle("hidden", !examples.length);

  // Options are tucked away, so say which ones are changing the answer
  const drawUsing = () => {
    const chosen = id => find(id).selectedOptions[0].text;
    const using = [
      state.lag !== DEFAULT_CORRELATION.lag && `results from ${chosen("lag").toLowerCase()}`,
      factors.has(state.cause) && state.split === "since" && chosen("split"),
      state.only && `only days with ${factors.get(state.only).label}`,
      state.measure !== DEFAULT_CORRELATION.measure && chosen("measure")
    ].filter(Boolean);
    const reset = document.createElement("button");
    reset.type = "button";
    reset.textContent = "Reset";
    reset.addEventListener("click", () => {
      const { lag, split, threshold, only, measure } = DEFAULT_CORRELATION;
      Object.assign(state, { lag, split, threshold, only, measure });
      renderCorrelations(records, startDate, endDate);
    });
    find("using").replaceChildren(`Using: ${using.join(" · ")} `, reset);
    find("using").classList.toggle("hidden", !using.length);
  };

  const update = () => {
    destroyCorrelationCharts(panel);
    examples.forEach(({ cause, result, button }) =>
      button.setAttribute("aria-pressed", String(state.results.length === 1 && state.cause === cause && state.results[0] === result)));
    drawUsing();
    const lastDay = days[days.length - 1];
    let dates = days;
    if (state.days === "range") dates = days.filter(date => (!startDate || date >= startDate) && (!endDate || date <= endDate));
    else if (state.days !== "all") dates = days.filter(date => date > shiftDate(lastDay, -Number(state.days)));
    const only = factors.get(state.only);
    if (only) dates = dates.filter(date => only.values.get(date) > 0);

    const output = find("output");
    output.replaceChildren();
    if (!dates.length && state.days === "range") {
      addCorrelationText(output, `No logged days${startDate && endDate ? ` from ${formatAvgDate(startDate)} to ${formatAvgDate(endDate)}` : " in those dates"}.`, "compare-summary");
      addCorrelationText(output, "Change From / To at the top, or pick other Dates.");
      return;
    }
    state.results.forEach(resultId => {
      const section = document.createElement("section");
      output.append(section);
      if (state.cause === "any" || resultId === "any") {
        showStrongestLinks(section, resultId, data, { ...state, dates, split: "auto" }, (cause, result) => {
          state.results[state.results.indexOf(resultId)] = result;
          setCause(cause);
          drawResults();
          update();
          panel.scrollIntoView({ block: "start" });
        });
      } else {
        showCorrelation(section, factors.get(state.cause), factors.get(resultId), data, { ...state, dates, titled: state.results.length > 1 });
      }
    });
    const note = document.createElement("p");
    note.className = "compare-note";
    note.textContent = CORRELATION_NOTE;
    output.append(note);
  };

  causeSelect.addEventListener("change", () => {
    if (causeSelect.value === "any" && state.results.includes("any")) {
      state.results = [...DEFAULT_CORRELATION.results];
      drawResults();
    }
    setCause(causeSelect.value);
    update();
  });
  onlySelect.addEventListener("change", () => { state.only = onlySelect.value; update(); });
  splitSelect.addEventListener("change", () => { state.split = splitSelect.value; drawSplit(); update(); });
  thresholdInput.addEventListener("input", () => { state.threshold = thresholdInput.value; update(); });
  ["lag", "days", "measure", "show"].forEach(name => {
    find(name).value = state[name];
    find(name).addEventListener("change", e => { state[name] = e.target.value; update(); });
  });
  find("options").open = state.optionsOpen;
  find("options").addEventListener("toggle", e => { state.optionsOpen = e.target.open; });
  find("add").addEventListener("click", () => {
    const unused = ["bm", "pain", "behavior", "sleep"].find(id => factors.has(id) && !state.results.includes(id) && id !== state.cause) || "bm";
    state.results.push(unused);
    drawResults();
    update();
  });
  find("swap").addEventListener("click", () => {
    const [cause, result] = [state.results[0], state.cause];
    state.results = [result];
    setCause(cause);
    drawResults();
    update();
  });

  drawResults();
  drawSplit();
  update();
}

function clearCorrelations() {
  const panel = document.getElementById("correlations");
  if (!panel) return;
  destroyCorrelationCharts(panel);
  panel.replaceChildren();
  panel.classList.add("hidden");
}

function destroyCorrelationCharts(panel) {
  panel.querySelectorAll("canvas").forEach(canvas => Chart.getChart(canvas)?.destroy());
}

function addCorrelationText(section, text, className = "compare-note") {
  const p = document.createElement("p");
  p.className = className;
  p.textContent = text;
  section.append(p);
}

function addCorrelationTitle(section, text) {
  const title = document.createElement("h5");
  title.className = "compare-title";
  title.textContent = text;
  section.append(title);
}

function showCorrelation(section, cause, result, data, options) {
  // The two menus already say this when there is only one result
  if (options.titled) addCorrelationTitle(section, `${cause.label} → ${result.label}`);
  if (cause === result) {
    addCorrelationText(section, "Pick two different things to compare.", "compare-summary");
    return;
  }

  const analysis = analyzeCorrelation(cause, result, data, options);
  const { split, low, high, share, pairs, status } = analysis;
  const addDates = () => addCorrelationText(section, `Dates: ${formatDateSpan(pairs[0].date, pairs[pairs.length - 1].resultDate)}`, "correlation-dates");
  const count = (n, text) => `${n} ${n === 1 ? text.replace(/^days/, "day") : text}`;
  if (!pairs.length) {
    addCorrelationText(section, "There are no days with both of these recorded.", "compare-summary");
    return;
  }
  if (status === "same") {
    addCorrelationText(section, `Nothing to compare: "${cause.label}" had the same value on all ${pairs.length} days.`, "compare-summary");
    addDates();
    return;
  }

  // The kinds that make up the result, such as hard, normal and loose bowel movements.
  // Checking several makes a lucky match more likely, so each has to be clearer than usual.
  const parts = cause.family === result.family ? [] : getCorrelationParts(result, data.factors)
    .map(part => analyzeCorrelation(cause, part, data, options)).filter(part => part.pairs.length === pairs.length && part.split);
  const linkedParts = parts.filter(part => part.status === "link" && part.certainty >= 3);
  const links = [...(status === "link" ? [analysis] : []), ...linkedParts].sort((a, b) => Math.abs(b.score) - Math.abs(a.score));

  // The main point in one sentence, then how sure it is
  const ys = pairs.map(pair => pair.y);
  if (links.length) {
    addCorrelationText(section, `${describeCorrelation(links[0])}.`, "compare-summary");
    if (links.length > 1) addCorrelationText(section, `Also ${links.slice(1, 4).map(describeChange).join(", ")}.`, "correlation-also");
    addCorrelationText(section, `${describeStrength(links[0].score)} · ${pairs.length} days compared`, "correlation-strength");
  } else if (status === "early") {
    const [fewer, text] = low.length < high.length ? [low.length, split.low] : [high.length, split.high];
    addCorrelationText(section, `Too early to tell: ${fewer ? "only " : ""}${count(fewer || "no", text)}.`, "compare-summary");
    addCorrelationText(section, `It needs at least ${MIN_CORRELATION_DAYS} days on each side.`);
  } else if (Math.max(...ys) === Math.min(...ys) && parts.every(part => part.pairs.every(pair => pair.y === part.pairs[0].y))) {
    addCorrelationText(section, `Nothing to compare: "${result.label}" ${Math.max(...ys) ? "had the same value every day" : "wasn't recorded on any of these days"}.`, "compare-summary");
    addDates();
    return;
  } else if (status === "once") {
    if (analysis.regular) {
      addCorrelationText(section, "Too early to tell: both follow a steady every-other-day pattern.", "compare-summary");
      addCorrelationText(section, "Two steady patterns can line up by chance.");
    } else {
      addCorrelationText(section, "Too early to tell: these only changed together once or twice.", "compare-summary");
      addCorrelationText(section, "Two long streaks can line up by chance. For a single start or stop, \"What changed?\" in the New Foods, Enzymes and Medicines views fits better.");
    }
  } else {
    addCorrelationText(section, `No clear link between ${cause.name} and ${result.name}.`, "compare-summary");
    addCorrelationText(section, `Any difference below could easily be chance · ${pairs.length} days compared`, "correlation-strength");
  }
  addDates();
  if (cause.family === result.family) {
    addCorrelationText(section, "These two partly measure the same thing, so a link between them is expected.", "compare-caution");
  }

  const sides = [
    { side: split.sides[0], color: "before", text: count(low.length, split.low) },
    { side: split.sides[1], color: "after", text: count(high.length, split.high) }
  ];
  section.append(createCompareKey(sides));

  // Bowel movements always show each type; the rest only when a kind stands out
  const shownParts = result.id === "bm" ? parts : linkedParts;
  const highestOf = list => Math.max(...list.flatMap(item => [item.lowAverage || 0, item.highAverage || 0]));
  const toRow = part => ({ label: part.result.label, before: part.lowAverage, after: part.highAverage });
  const highest = highestOf([analysis, ...shownParts]);
  const places = highest < 1 ? 100 : 10;
  const format = value => share ? `${Math.round(value * 100)}%` : String(Math.round(value * places) / places);
  const later = analysis.lag === 0 ? "" : analysis.lag === 1 ? ", the next day" : `, ${analysis.lag} days later`;
  const measured = share
    ? `How many of these days had ${result.withText ? result.withText.replace(/^days (with )?/, "") : result.name}${later}`
    : result.rating ? `Average bowel movement type (1 hard to 7 loose)${later}` : `Average ${result.noun} per day${later}`;
  if (options.show === "bars") {
    section.append(createCompareGraph([{ label: measured, before: analysis.lowAverage, after: analysis.highAverage }, ...shownParts.map(toRow)],
      share ? 1 : result.rating ? 7 : highest, format, sides));
  } else {
    drawCorrelationChart(section, analysis, options.show);
  }

  const happened = list => list.length ? `${list.filter(pair => pair.y > 0).length} of ${list.length}` : "–";
  const averages = [analysis.lowAverage, analysis.highAverage].map(value => value === null ? "–" : share ? format(value) : String(Math.round(value * 100) / 100));
  const rows = [
    [share ? "Share of days" : "Average", ...averages],
    ...(result.amount || result.rating ? [] : [["Days it happened", happened(low), happened(high)]]),
    ["Days compared", low.length, high.length]
  ];
  const details = document.createElement("details");
  details.className = "compare-numbers";
  details.innerHTML = `<summary>More details</summary>
    <table class="compare-table">
      <thead><tr><td></td>${split.sides.map(side => `<th scope="col">${side}</th>`).join("")}</tr></thead>
      <tbody>${rows.map(([label, a, b]) => `<tr><th scope="row">${label}</th><td>${a}</td><td>${b}</td></tr>`).join("")}</tbody>
    </table>`;
  if (parts.length && !(options.show === "bars" && shownParts.length === parts.length)) {
    addCorrelationText(details, share ? "How many of these days had each kind:" : "Average per day of each kind:");
    details.append(createCompareGraph(parts.map(toRow), share ? 1 : highestOf(parts), format, sides));
  }
  if (status !== "early") addCorrelationText(details, `Link score: ${Math.round(analysis.score * 100) / 100}. It runs from −1 (always opposite) through 0 (no link) to 1 (always together).`);
  addCorrelationText(details, "Only days with a log are used. If something wasn't filled in on a logged day, it counts as none, except sleep, walking, mood, day summary and bowel movement details, where the day is skipped.");
  section.append(details);

  const dates = document.createElement("details");
  dates.className = "compare-numbers";
  const summary = document.createElement("summary");
  summary.textContent = "See the dates";
  dates.append(summary);
  if (analysis.lag) addCorrelationText(dates, `These are the days for ${cause.label}. The result is from ${analysis.lag === 1 ? "the next day" : `${analysis.lag} days later`}.`);
  const list = createCompareKey([low, high].map((side, i) => ({ ...sides[i], text: listDates(side.map(pair => pair.date)) })));
  dates.append(list);
  section.append(dates);
}

const formatDateSpan = (start, end) => start === end ? formatAvgDate(start) : `${formatAvgDate(start)} – ${formatAvgDate(end)}`;

// "Sep 1–Sep 3, Sep 7 (2026)", with days in a row joined together and each year named once
function listDates(dates) {
  const short = date => new Date(date + "T00:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric" });
  const years = new Map();
  dates.forEach(date => {
    const year = date.slice(0, 4);
    if (!years.has(year)) years.set(year, []);
    const runs = years.get(year);
    const last = runs[runs.length - 1];
    if (last && shiftDate(last[1], 1) === date) last[1] = date;
    else runs.push([date, date]);
  });
  return [...years].map(([year, runs]) =>
    `${runs.map(([start, end]) => start === end ? short(start) : `${short(start)} – ${short(end)}`).join(", ")} (${year})`).join("; ") || "none";
}

function getCorrelationParts(result, factors) {
  if (result.id === "bm") return ["bm:hard", "bm:normal", "bm:loose"].map(id => factors.get(id)).filter(Boolean);
  if (result.id !== "pain" && result.id !== "behavior") return [];
  const total = factor => [...factor.values.values()].reduce((sum, n) => sum + n, 0);
  const kinds = [...factors.values()].filter(factor => factor.id.startsWith(`${result.id}:`) && total(factor))
    .sort((a, b) => result.id === "pain" ? 0 : total(b) - total(a)).slice(0, 6);
  return kinds.length > 1 ? kinds : []; // a single kind would only repeat the total
}

// Ready-made comparisons to tap. Only ones with enough days for an answer are offered.
function getCorrelationExamples(data) {
  const { days, factors } = data;
  const options = { ...DEFAULT_CORRELATION, dates: days };
  const works = (cause, result) => !["early", "same", "once"].includes(analyzeCorrelation(cause, factors.get(result), data, options).status);
  const firstDay = factor => [...factor.values].find(([, value]) => value > 0)?.[0] || "";
  // The newest food or enzyme that has been had on enough days
  const newest = (mode, result) => [...factors.values()].filter(factor => factor.id.startsWith(`${mode}:item:`) && firstDay(factor) > days[0])
    .sort((a, b) => firstDay(b).localeCompare(firstDay(a))).find(factor => works(factor, result));
  const dosage = [...factors.values()].filter(factor => factor.id.startsWith("dose:")).find(factor => works(factor, "pain"));

  const examples = [
    [factors.get("pain"), "behavior"], [factors.get("soup"), "bm"],
    [newest("food", "pain"), "pain"], [newest("enzyme", "bm"), "bm"], [dosage, "pain"]
  ].filter(([cause, result]) => cause && works(cause, result))
    .map(([cause, result]) => ({ cause: cause.id, result, text: `${capitalize(cause.name)} → ${factors.get(result).label}` }));
  if (examples.length) examples.push({ cause: "any", result: "pain", text: "What goes with pain?" });
  return examples;
}

// Lists the clearest links for one side when the other side is "anything"
function showStrongestLinks(section, resultId, data, options, open) {
  const { factors } = data;
  const fromResult = resultId !== "any";
  const chosen = factors.get(fromResult ? resultId : options.cause);
  addCorrelationTitle(section, fromResult ? `What goes together with: ${chosen.label}` : `What changes with: ${chosen.label}`);

  const others = [...factors.values()].filter(factor => factor.family !== chosen.family && (fromResult || RESULT_FAMILIES.includes(factor.family)));
  const analyses = others.map(other => fromResult ? analyzeCorrelation(other, chosen, data, options) : analyzeCorrelation(chosen, other, data, options));
  const checked = analyses.filter(analysis => analysis.status === "link" || analysis.status === "none");
  // With this many checks some would pass by chance, so each has to be clearer than usual
  const links = checked.filter(analysis => analysis.status === "link" && analysis.certainty >= 3)
    .sort((a, b) => Math.abs(b.score) - Math.abs(a.score)).slice(0, 10);

  addCorrelationText(section, links.length ? `${links.length === 1 ? "1 link stands" : `${links.length} links stand`} out. Tap one to see it.`
    : checked.length ? "Nothing stands out so far." : "Too early to tell: there aren't enough logged days yet.", "compare-summary");
  if (options.dates.length) addCorrelationText(section, `Dates: ${formatDateSpan(options.dates[0], options.dates[options.dates.length - 1])}`, "correlation-dates");
  links.forEach(analysis => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "correlation-link";
    const strength = document.createElement("span");
    strength.textContent = describeStrength(analysis.score);
    button.append(describeCorrelation(analysis), strength);
    button.addEventListener("click", () => open(analysis.cause.id, analysis.result.id));
    section.append(button);
  });
  if (checked.length) {
    const skipped = analyses.length - checked.length;
    addCorrelationText(section, `Checked ${checked.length} thing${checked.length === 1 ? "" : "s"}.${skipped ? ` ${skipped} more didn't have enough days to compare.` : ""} When this many are checked, a few can match by chance, so treat these as ideas to look into.`);
  }
}

function drawCorrelationChart(section, analysis, show) {
  const { cause, result, pairs, split, share } = analysis;
  const css = getComputedStyle(document.documentElement);
  const color = isHigh => css.getPropertyValue(isHigh ? "--after" : "--before").trim();
  const resultLabel = share ? `${result.label}: yes or no` : result.label;
  const addCanvas = (height, label) => {
    const box = document.createElement("div");
    box.className = "correlation-chart";
    box.style.height = height;
    const canvas = document.createElement("canvas");
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", label);
    box.append(canvas);
    section.append(box);
    return canvas;
  };
  const yesNoTicks = { stepSize: 1, callback: value => value === 0 ? "No" : value === 1 ? "Yes" : "" };
  const yesNoAxis = yesNo => yesNo ? { min: 0, max: 1, ticks: yesNoTicks } : { beginAtZero: true, ticks: { precision: 0 } };
  const axis = (text, yesNo, extra = {}) => ({ ...yesNoAxis(yesNo), title: { display: true, text, font: { weight: "bold" } }, ...extra });

  if (show === "dots") {
    // Days with the same two values share one dot, which grows with the number of days
    const spots = new Map();
    pairs.forEach(({ x, y, isHigh }) => {
      const id = `${x}|${y}|${isHigh}`;
      if (!spots.has(id)) spots.set(id, { x, y, isHigh, days: 0 });
      spots.get(id).days++;
    });
    const points = [...spots.values()];
    addCorrelationText(section, "Each dot is a day. Bigger dots are several days with the same numbers.");
    const padded = yesNo => yesNo ? { min: -0.3, max: 1.3, afterBuildTicks: scale => { scale.ticks = [{ value: 0 }, { value: 1 }]; } } : { grace: "8%" };
    new Chart(addCanvas("16rem", `${cause.label} and ${resultLabel} for each day`), {
      type: "bubble",
      data: { datasets: [false, true].map(isHigh => ({
        label: split.sides[Number(isHigh)],
        data: points.filter(point => point.isHigh === isHigh).map(point => ({ ...point, r: Math.min(16, 3 + 2 * Math.sqrt(point.days)) })),
        backgroundColor: `${color(isHigh)}b3`, borderColor: color(isHigh)
      })) },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: ({ raw }) => `${raw.days} day${raw.days === 1 ? "" : "s"}` } } },
        scales: { x: axis(cause.label, cause.yesNo, padded(cause.yesNo)), y: axis(resultLabel, share, padded(share)) }
      }
    });
    return;
  }

  // Two charts, one above the other, because the two things are rarely on the same scale
  // The same width for both scales keeps the days lined up
  const sameWidth = scale => { scale.width = Math.max(scale.width, Chart.defaults.font.size * 3); };
  const shortDate = date => new Date(date + "T00:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric" });
  [[cause.label, "x", cause.yesNo, "date"], [resultLabel, "y", share, "resultDate"]].forEach(([label, key, yesNo, date]) => {
    addCorrelationText(section, label, "compare-group-label");
    new Chart(addCanvas("9rem", `${label}, day by day`), {
      type: "bar",
      data: { labels: pairs.map(pair => shortDate(pair[date])), datasets: [{ data: pairs.map(pair => pair[key]), backgroundColor: pairs.map(pair => color(pair.isHigh)), maxBarThickness: 24 }] },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: { x: { ticks: { maxTicksLimit: 6, maxRotation: 0 }, grid: { display: false } }, y: { ...yesNoAxis(yesNo), afterFit: sameWidth } }
      }
    });
  });
}

export async function renderFirstFoodCalendar(startDate, endDate, records, mode = "food") {
  const itemWord = INTRO_WORDS[mode];
  const renderId = ++analyticsRenderId;
  const grid = document.getElementById("calendar-grid");
  const titleHeader = document.getElementById("calendar-title");
  const navContainer = document.getElementById("calendar-month-nav");
  if (!grid) return;
  grid.innerHTML = "";

  if (!startDate || !endDate) return;

  // Retrieve custom foods from Firestore instead of localStorage
  let customFoods = [];
  const user = currentUser || auth.currentUser;
  if (user && mode === "food") {
    try {
      const docRef = doc(db, "users", user.uid, "logs", "food_settings");
      const docSnap = await getDoc(docRef);
      if (docSnap.exists() && Array.isArray(docSnap.data().customFoods)) {
        customFoods = docSnap.data().customFoods;
      }
    } catch (err) {
      console.error("Error fetching custom foods for calendar:", err);
    }
    // Another view (or a newer render of this one) took over while waiting
    if (renderId !== analyticsRenderId) return;
  }

  const highlightedNames = new Set(
    customFoods
      .filter(f => f.isHighlighted === true)
      .map(f => f.name.toLowerCase().trim())
  );

  const firstFoodDates = {};

  const sortedRecords = [...records].sort((a, b) => {
    const dateA = (a.data || a).date || "";
    const dateB = (b.data || b).date || "";
    return dateA.localeCompare(dateB);
  });

  sortedRecords.forEach(item => {
    const logData = item.data || item;
    const logDate = logData.date;
    if (!logDate) return;

    // Medicines are tracked automatically from the item history below
    if (mode === "medicine") return;

    // Enzyme mode: first date each added (custom) enzyme was logged as taken
    if (mode === "enzyme") {
      Object.entries(logData.enzymes || {}).forEach(([k, v]) => {
        if (!k.startsWith("custom_") || !v || !v.name || !v.checked) return;
        const n = v.name.trim();
        const formatted = n.charAt(0).toUpperCase() + n.slice(1);
        if (!firstFoodDates[formatted]) firstFoodDates[formatted] = logDate;
      });
      return;
    }

    // Flatten ingredients from 'soups', 'foods', or 'foodData'
    const ingredientsToProcess = [];

    if (Array.isArray(logData.soups)) {
      logData.soups.forEach(soup => {
        if (Array.isArray(soup.ingredients)) {
          ingredientsToProcess.push(...soup.ingredients);
        }
      });
    }
    if (Array.isArray(logData.foods)) {
      ingredientsToProcess.push(...logData.foods);
    } else if (logData.foodData) {
      const foods = Array.isArray(logData.foodData) ? logData.foodData : [logData.foodData];
      ingredientsToProcess.push(...foods);
    }

    ingredientsToProcess.forEach(f => {
      if (!f) return;

      let foodName = "";
      let isHighlighted = false;

      if (typeof f === "object") {
        foodName = f.name || f.food || f.label || "";
        isHighlighted = f.isHighlighted === true || f.isNew === true;
      } else {
        foodName = String(f);
      }

      foodName = foodName.replace(/_/g, " ").trim();
      if (!foodName) return;

      const lowerName = foodName.toLowerCase();
      const isNew = isHighlighted || highlightedNames.has(lowerName);

      // Store ONLY the earliest date this highlighted food was logged
      if (isNew) {
        const formattedName = foodName.charAt(0).toUpperCase() + foodName.slice(1);
        if (!firstFoodDates[formattedName]) {
          firstFoodDates[formattedName] = logDate;
        }
      }
    });
  });

  const itemHistory = getItemHistory(mode, records);
  const lastTakenDates = {};    // medicine name -> last day it was logged as taken
  const stoppedMedicines = {};  // date -> medicines whose last dose was that day
  if (mode === "medicine") {
    itemHistory.forEach(item => {
      const lastTaken = item.dates[item.dates.length - 1];
      firstFoodDates[item.name] = item.dates[0];
      lastTakenDates[item.name] = lastTaken;
      if (isMedicineStopped(item, records)) (stoppedMedicines[lastTaken] ||= []).push(item.name);
    });
  }

  // Build month range for navigation
  const monthsInRange = [];
  let curr = new Date(startDate + "T00:00:00");
  const last = new Date(endDate + "T00:00:00");

  while (curr <= last) {
    const yyyy = curr.getFullYear();
    const mm = String(curr.getMonth() + 1).padStart(2, "0");
    const key = `${yyyy}-${mm}`;
    if (!monthsInRange.includes(key)) monthsInRange.push(key);
    curr.setMonth(curr.getMonth() + 1);
    curr.setDate(1);
  }

  if (!window.activeCalendarMonth || !monthsInRange.includes(window.activeCalendarMonth)) {
    window.activeCalendarMonth = monthsInRange[0];
  }

  const [activeYearStr, activeMonthStr] = window.activeCalendarMonth.split("-");
  const activeYear = parseInt(activeYearStr, 10);
  const activeMonthIndex = parseInt(activeMonthStr, 10) - 1;

  // Month Navigation Buttons
  if (navContainer) {
    navContainer.innerHTML = "";
    if (monthsInRange.length > 1) {
      monthsInRange.forEach(mKey => {
        const [yStr, mStr] = mKey.split("-");
        const mDate = new Date(parseInt(yStr, 10), parseInt(mStr, 10) - 1, 1);
        const btnLabel = mDate.toLocaleString("default", { month: "short", year: "numeric" });

        const btn = document.createElement("button");
        btn.type = "button";
        btn.innerText = btnLabel;
        btn.style.padding = "4px 10px";
        btn.style.fontSize = "0.8rem";
        btn.style.borderRadius = "4px";
        btn.style.border = "1px solid var(--border-strong)";
        btn.style.cursor = "pointer";

        if (mKey === window.activeCalendarMonth) {
          btn.style.backgroundColor = "var(--nav-button)";
          btn.style.color = "#ffffff";
          btn.style.fontWeight = "bold";
        } else {
          btn.style.backgroundColor = "var(--surface)";
          btn.style.color = "var(--text-2)";
        }

        btn.addEventListener("click", () => {
          window.activeCalendarMonth = mKey;
          renderAnalyticsChart();
        });

        navContainer.appendChild(btn);
      });
    }
  }

  if (titleHeader) {
    const monthName = new Date(activeYear, activeMonthIndex, 1).toLocaleString("default", { month: "long" });
    titleHeader.innerText = `${monthName} ${activeYear} First ${itemWord} Introductions`;
  }

  // Map active month introductions
  const dateIntroductionsMap = {};
  const allFoods = Object.keys(firstFoodDates).sort();

  allFoods.forEach(food => {
    const introDate = firstFoodDates[food];
    if (introDate && introDate.startsWith(window.activeCalendarMonth)) {
      if (!dateIntroductionsMap[introDate]) dateIntroductionsMap[introDate] = [];
      dateIntroductionsMap[introDate].push({
        name: food,
        color: "#2980b9"
      });
    }
  });

  // Calendar Header Days
  const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  dayNames.forEach(day => {
    const header = document.createElement("div");
    header.style.fontWeight = "bold";
    header.style.padding = "4px 0";
    header.innerText = day;
    grid.appendChild(header);
  });

  const firstDayIndex = new Date(activeYear, activeMonthIndex, 1).getDay();
  const totalDays = new Date(activeYear, activeMonthIndex + 1, 0).getDate();

  for (let i = 0; i < firstDayIndex; i++) {
    grid.appendChild(document.createElement("div"));
  }

  // Render Days
  for (let d = 1; d <= totalDays; d++) {
    const dayStr = String(d).padStart(2, "0");
    const monthStrFormatted = String(activeMonthIndex + 1).padStart(2, "0");
    const fullDateKey = `${activeYear}-${monthStrFormatted}-${dayStr}`;
    const introducedFoods = dateIntroductionsMap[fullDateKey] || [];

    const cell = document.createElement("div");
    cell.style.border = "1px solid var(--border)";
    cell.style.borderRadius = "4px";
    cell.style.padding = "4px 2px";
    cell.style.minHeight = "55px";
    cell.style.backgroundColor = "var(--surface)";
    cell.style.display = "flex";
    cell.style.flexDirection = "column";
    cell.style.alignItems = "center";

    const numSpan = document.createElement("span");
    numSpan.style.fontWeight = "bold";
    numSpan.style.fontSize = "0.8rem";
    numSpan.style.marginBottom = "3px";
    numSpan.innerText = d;
    cell.appendChild(numSpan);

    const badgeContainer = document.createElement("div");
    badgeContainer.style.display = "flex";
    badgeContainer.style.flexDirection = "column";
    badgeContainer.style.gap = "2px";
    badgeContainer.style.width = "100%";
    badgeContainer.style.alignItems = "center";

    introducedFoods.forEach(item => {
      const badge = document.createElement("span");
      badge.style.backgroundColor = item.color;
      badge.style.color = "#ffffff";
      badge.style.borderRadius = "3px";
      badge.style.padding = "1px 4px";
      badge.style.fontSize = "max(10px, 0.65rem)";
      badge.style.fontWeight = "600";
      badge.style.whiteSpace = "nowrap";
      badge.style.overflow = "hidden";
      badge.style.textOverflow = "ellipsis";
      badge.style.maxWidth = "90%";
      badge.innerText = item.name;
      badge.title = `Introduced on ${fullDateKey}: ${item.name}`;
      badgeContainer.appendChild(badge);
    });

    (stoppedMedicines[fullDateKey] || []).forEach(name => {
      const badge = document.createElement("span");
      badge.className = "stopped-badge";
      badge.innerText = `✕ ${name}`;
      badge.title = `Stopped. Last taken on ${fullDateKey}: ${name}`;
      badgeContainer.appendChild(badge);
    });

    cell.appendChild(badgeContainer);
    grid.appendChild(cell);
  }

  if (Object.keys(stoppedMedicines).some(date => date.startsWith(window.activeCalendarMonth))) {
    const legend = document.createElement("div");
    legend.className = "calendar-legend";
    legend.textContent = "Filled = first day taken. ✕ = stopped, shown on the last day it was taken.";
    grid.appendChild(legend);
  }

  if (mode === "medicine") renderMedicineMatches(itemHistory);
  renderIntroCompare(mode, itemHistory, firstFoodDates, records);

  // Summary List Underneath Calendar
  let listContainer = document.getElementById("calendar-food-list");
  if (!listContainer && grid.parentNode) {
    listContainer = document.createElement("div");
    listContainer.id = "calendar-food-list";
    grid.parentNode.appendChild(listContainer);
  }

  if (listContainer) {
    listContainer.innerHTML = "";
    listContainer.style.marginTop = "20px";
    listContainer.style.width = "100%";

    const sortedIntroductions = Object.entries(firstFoodDates).sort((a, b) => b[1].localeCompare(a[1]));

    if (sortedIntroductions.length === 0) {
      listContainer.innerHTML = `<p style="color: var(--text-5); font-style: italic; font-size: 0.9rem; text-align: center;">No new ${itemWord.toLowerCase()}s introduced yet.</p>`;
    } else {
      const title = document.createElement("h4");
      title.innerText = `All Introduced ${itemWord}s Log`;
      title.style.marginBottom = "10px";
      title.style.color = "var(--heading)";
      title.style.textAlign = "left";
      listContainer.appendChild(title);

      const ul = document.createElement("ul");
      ul.style.listStyle = "none";
      ul.style.padding = "0";
      ul.style.margin = "0";

      sortedIntroductions.forEach(([foodName, dateStr]) => {
        const li = document.createElement("li");
        li.style.display = "flex";
        li.style.justifyContent = "space-between";
        li.style.padding = "8px 12px";
        li.style.marginBottom = "6px";
        li.style.backgroundColor = "var(--surface)";
        li.style.border = "1px solid var(--border)";
        li.style.borderLeft = "4px solid #2980b9";
        li.style.borderRadius = "4px";
        li.style.fontSize = "0.85rem";

        const formattedDate = new Date(dateStr + "T00:00:00").toLocaleDateString(undefined, {
          month: 'short',
          day: 'numeric',
          year: 'numeric'
        });

        const nameEl = document.createElement("strong");
        nameEl.textContent = foodName;
        nameEl.style.overflowWrap = "anywhere";
        const dateEl = document.createElement("span");
        // Medicines in the very first log were probably started before logging began
        dateEl.textContent = mode === "medicine" && dateStr === sortedRecords[0]?.data?.date
          ? `${formattedDate} (first log)`
          : formattedDate;
        dateEl.style.cssText = "color: var(--text-5); text-align: right; flex-shrink: 0; margin-left: auto; padding-left: 8px;";
        if (mode === "medicine") {
          const lastTaken = lastTakenDates[foodName];
          const stopped = (stoppedMedicines[lastTaken] || []).includes(foodName);
          const lastEl = document.createElement("div");
          lastEl.textContent = `${stopped ? "Stopped, last taken" : "Last taken"} ${formatAvgDate(lastTaken)}`;
          if (stopped) lastEl.className = "stopped-text";
          dateEl.prepend("Started ");
          dateEl.append(lastEl);
        }
        const leftEl = document.createElement("div");
        leftEl.append(nameEl);
        // Dates move below the name when there isn't room for both
        li.style.flexWrap = "wrap";
        leftEl.style.flex = "1 1 8rem";
        if (mode === "medicine") leftEl.append(describeSpellings(itemHistory.find(item => item.name === foodName)));
        li.append(leftEl, dateEl);
        ul.appendChild(li);
      });

      listContainer.appendChild(ul);
    }
  }
}

// Fetch goal from the user's subcollection
async function getGoal(type) {
  // Hardcoded defaults if no goal is stored in Firebase yet
  const defaultGoals = {
    water: 8,
    formula: 30,
    walk: 30,  // 30 minutes
    sleep: 8   // 8 hours
  };

  const user = currentUser || auth.currentUser;
  if (!user) return defaultGoals[type] || 0;

  try {
    const docRef = doc(db, "users", user.uid, "logs", "goal_settings");
    const docSnap = await getDoc(docRef);

    if (docSnap.exists() && docSnap.data()[type] !== undefined) {
      const val = parseFloat(docSnap.data()[type]);
      return isNaN(val) ? (defaultGoals[type] || 0) : val;
    }
  } catch (err) {
    console.error(`Error reading ${type} goal: `, err);
  }

  return defaultGoals[type] || 0;
}

// Populate input fields with saved or default values
export async function loadUserGoals() {
  const fields = ["formula", "water", "walk", "sleep"];
  for (const type of fields) {
    const input = document.getElementById(`${type}-goal-input`);
    if (input) input.value = await getGoal(type);
  }
}

// Save goal to the user's subcollection
async function saveGoalToFirebase(type) {
  const input = document.getElementById(`${type}-goal-input`);
  if (!input) return;

  const newGoal = parseFloat(input.value);
  if (isNaN(newGoal) || newGoal < 0) {
    alert("Please enter a valid goal number.");
    return;
  }

  const user = auth.currentUser;
  if (!user) return;

  try {
    const goalDocRef = doc(db, "users", user.uid, "logs", "goal_settings");
    await setDoc(goalDocRef, { [type]: newGoal }, { merge: true });
    
    // Re-render chart with new goal line
    if (typeof renderAnalyticsChart === "function") {
      await renderAnalyticsChart();
    }
  } catch (err) {
    console.error(`Error saving ${type} goal:`, err);
  }
}

// Bind button clicks on page load
document.addEventListener("DOMContentLoaded", () => {
  ["formula", "water", "walk", "sleep"].forEach(type => {
    const btn = document.getElementById(`set-${type}-goal-btn`);
    if (btn) {
      btn.addEventListener("click", () => saveGoalToFirebase(type));
    }
  });
});

// Render cards in the UI for each recorded soup
function renderSavedSoups() {
  savedSoupsList.innerHTML = "";

  if (loggedSoups.length === 0) {
    savedSoupsList.innerHTML = `<p style="font-size: 0.95rem; color: var(--text-5); margin: 0;">No soups recorded yet.</p>`;
    return;
  }

  loggedSoups.forEach((savedSoup, index) => {
    const soup = escapeHtml(savedSoup);
    const card = document.createElement("div");
    card.style.cssText = "position: relative; background: var(--surface); border: 1px solid var(--border); border-radius: 6px; padding: 12px 4.6875rem 12px 14px; margin-bottom: 10px; width: 100%; box-sizing: border-box;";

    const formattedTime = soup.time ? formatTo12Hour(soup.time) : "No time";
    
    // Format ingredients and highlight custom ones
    const ingredientSummary = soup.ingredients.map(i => {
      const name = i.name.replace(/_/g, " ");
      const amt = i.amount ? ` (${i.amount}${i.unit ? ` ${i.unit}` : ''})` : "";
      
      if (i.isHighlighted || i.highlighted) {
        return `<span style="background-color: #fafa00; padding: 2px 6px; border-radius: 4px; font-weight: bold;">${name}${amt}</span>`;
      }
      return `${name}${amt}`;
    }).join(", ");
    
    const currentConsumedTime = soup.consumedTime || "";

    card.innerHTML = `
      <div style="display: flex; flex-direction: column; gap: 6px;">
        <p style="margin: 0; font-weight: bold; font-size: 1rem; color: var(--heading); line-height: 1.2;">
          ${soup.name} <span style="font-weight: normal; color: var(--text-4); font-size: 0.9rem;">(Created at ${formattedTime})</span>
        </p>
        <p style="margin: 0; font-size: 0.9rem; color: var(--text-3); word-break: break-word; line-height: 1.4;">
          <strong>Ingredients:</strong> ${ingredientSummary}
        </p>
        <div style="display: flex; align-items: center; gap: 8px; margin-top: 4px;">
          <label style="font-size: 0.9rem; font-weight: bold; color: var(--text-3); line-height: 1; margin: 0;">Time Consumed:</label>
          <input type="time" 
                 class="soup-consumed-time" 
                 data-index="${index}" 
                 value="${currentConsumedTime}" 
                 style="padding: 4px 8px; font-size: 0.9rem; border: 1px solid var(--border-strong); border-radius: 4px; height: 2rem; box-sizing: border-box;" />
        </div>
      </div>
      <!-- Action Buttons -->
      <div style="position: absolute; top: 10px; right: 10px; display: flex; gap: 4px;">
        <button type="button" onclick="window.editSoup(${index})" title="Edit Soup" style="padding: 4px 8px; background: var(--button); color: white; border: none; border-radius: 4px; cursor: pointer; font-weight: bold; font-size: 0.8rem; display: flex; align-items: center; justify-content: center;">Edit</button>
        <button type="button" onclick="window.removeSoup(${index})" title="Delete Soup" style="width: 1.625rem; height: 1.625rem; background: #e74c3c; color: white; border: none; border-radius: 4px; cursor: pointer; font-weight: bold; font-size: 0.85rem; display: flex; align-items: center; justify-content: center; padding: 0;">✕</button>
      </div>
    `;

    savedSoupsList.appendChild(card);
  });
}

// Populate the form to edit an existing soup
window.editSoup = function(index) {
  const soup = loggedSoups[index];
  if (!soup) return;

  clearGridSelection(); // Clear grid inputs first
  editingSoupIndex = index; // NOW set the index being edited

  // Populate metadata inputs
  if (typeof soupNameInput !== "undefined" && soupNameInput) {
    soupNameInput.value = soup.name || "";
  }
  if (typeof soupTimeInput !== "undefined" && soupTimeInput) {
    soupTimeInput.value = soup.time || "";
  }

  // Populate grid inputs with soup ingredients
  soup.ingredients.forEach(ing => {
    const inGrid = Array.from(document.querySelectorAll("#foods-grid input[name='food-check']")).some(cb => cb.value === ing.name);
    if (!inGrid) {
      document.getElementById("foods-grid").appendChild(createFoodRowElement(ing.name, ing.unit, "", false, !!ing.isHighlighted));
    }
    document.querySelectorAll("#foods-grid .food-row").forEach(row => {
      const checkbox = row.querySelector("input[type='checkbox']");
      const amountInput = row.querySelector("input[name='food-amount'], input[type='text'], input[type='number']");

      if (checkbox && checkbox.value === ing.name) {
        checkbox.checked = ing.checked ?? true;
        if (amountInput) amountInput.value = ing.amount || "";
      }
    });
  });

  if (saveSoupBtn) saveSoupBtn.textContent = "Update Soup";
};

// Update live time input listener
savedSoupsList?.addEventListener("input", (e) => {
  if (e.target.classList.contains("soup-consumed-time")) {
    const idx = e.target.getAttribute("data-index");
    if (idx !== null && loggedSoups[idx]) {
      loggedSoups[idx].consumedTime = e.target.value;
    }
  }
});

// Clear grid inputs after a soup is saved
function clearGridSelection() {
  document.querySelectorAll("#foods-grid .food-row").forEach(row => {
    const checkbox = row.querySelector("input[type='checkbox']");
    const amountInput = row.querySelector("input[name='food-amount'], input[type='text'], input[type='number']");
    if (checkbox) checkbox.checked = false;
    if (amountInput) amountInput.value = "";
  });
  if (typeof soupNameInput !== "undefined" && soupNameInput) soupNameInput.value = "";
  if (typeof soupTimeInput !== "undefined" && soupTimeInput) {
    soupTimeInput.value = "";
    delete soupTimeInput.dataset.clearedByUser;
  }
}

// Separate helper to fully reset edit state back to default
function resetEditState() {
  editingSoupIndex = null;
  if (typeof saveSoupBtn !== "undefined" && saveSoupBtn) saveSoupBtn.textContent = "Save Soup";
}

// Remove individual soup entry
window.removeSoup = function(index) {
  if (editingSoupIndex === index) {
    editingSoupIndex = null;
    if (saveSoupBtn) saveSoupBtn.textContent = "Save Soup";
    clearGridSelection();
  } else if (editingSoupIndex !== null && index < editingSoupIndex) {
    editingSoupIndex--;
  }
  loggedSoups.splice(index, 1);
  renderSavedSoups();
};

saveSoupBtn.addEventListener("click", () => {
  const selectedIngredients = [];

  document.querySelectorAll("#foods-grid .food-row").forEach(row => {
    const checkbox = row.querySelector("input[type='checkbox']");
    const amountInput = row.querySelector("input[name='food-amount'], input[type='text'], input[type='number']");
    const unitSpan = row.querySelector(".unit-label");
    const isHighlighted = row.classList.contains("new-food-highlight");

    if (checkbox && (checkbox.checked || (amountInput && amountInput.value.trim() !== ""))) {
      selectedIngredients.push({
        name: checkbox.value,
        checked: checkbox.checked,
        amount: amountInput ? amountInput.value.trim() : "",
        unit: unitSpan ? unitSpan.textContent.trim() : "",
        isHighlighted: isHighlighted
      });
    }
  });

  if (selectedIngredients.length === 0) {
    alert("Please select at least one ingredient for the soup.");
    return;
  }

  const soupName = soupNameInput.value.trim() || `Soup ${loggedSoups.length + 1}`;
  const wasCleared = Boolean(soupTimeInput?.dataset.clearedByUser);
  const createdTime = soupTimeInput?.value || (autoFillsTime("soup") && !wasCleared ? currentTimeValue() : "");

  // Check if we are updating an existing entry
  if (editingSoupIndex !== null && loggedSoups[editingSoupIndex]) {
    const before = loggedSoups[editingSoupIndex];
    const after = { ...before, name: soupName, time: createdTime, ingredients: selectedIngredients };
    if (wasCleared || untimedSoups.has(before)) untimedSoups.add(after);
    loggedSoups[editingSoupIndex] = after;
  } else {
    // Add new entry
    loggedSoups.push({
      name: soupName,
      time: createdTime,
      consumedTime: "",
      ingredients: selectedIngredients
    });
    if (wasCleared) untimedSoups.add(loggedSoups[loggedSoups.length - 1]);
  }

  renderSavedSoups();
  clearGridSelection();
  resetEditState(); // Clean up edit state after saving
});

function renderHandwashRows() {
  const container = document.getElementById("bm-handwash-container");
  if (!container) return;

  const bmRows = document.querySelectorAll(".bm-row");
  if (bmRows.length === 0) {
    container.innerHTML = `<p style="font-size: 0.85rem; color: var(--text-5); margin: 0;">No bowel movements logged yet.</p>`;
    return;
  }

  container.innerHTML = "";
  bmRows.forEach((row, index) => {
    const timeVal = row.querySelector(".bm-time")?.value || `Bowel Movement #${index + 1}`;
    
    const div = document.createElement("div");
    div.className = "bm-handwash-row";
    div.style.cssText = "display: flex; align-items: center; gap: 16px; font-size: 0.85rem;";
    div.innerHTML = `
      <span style="color: var(--text-3); min-width: 8.125rem; line-height: 1;">${timeVal}:</span>
      <div style="display: flex; align-items: center; gap: 16px;">
        <label style="display: flex; align-items: center; gap: 6px; cursor: pointer; margin: 0; line-height: 1;">
          <input type="radio" name="handwash_bm_${index}" value="yes" ${row.dataset.handwash === "yes" ? "checked" : ""} style="margin: 0; vertical-align: middle;" /> Yes
        </label>
        <label style="display: flex; align-items: center; gap: 6px; cursor: pointer; margin: 0; line-height: 1;">
          <input type="radio" name="handwash_bm_${index}" value="no" ${row.dataset.handwash === "no" ? "checked" : ""} style="margin: 0; vertical-align: middle;" /> No
        </label>
      </div>
      <br>
    `;
    // Remember the answer on the bowel movement, so adding or removing others keeps it
    div.addEventListener("change", (e) => { row.dataset.handwash = e.target.value; });
    container.appendChild(div);
  });
}

document.getElementById("sc-floss-select")?.addEventListener("change", (e) => {
  const otherInput = document.getElementById("sc-floss-other-input");
  if (!otherInput) return;

  if (e.target.value === "Other") {
    otherInput.style.display = "inline-block";
    otherInput.focus();
  } else {
    otherInput.style.display = "none";
    otherInput.value = "";
  }
});

// Render Walk Calendar
function renderWalkCalendar(startDate, endDate, records) {
  const grid = document.getElementById("calendar-grid");
  const titleHeader = document.getElementById("calendar-title");
  if (!grid) return;
  grid.innerHTML = "";

  const [activeYearStr, activeMonthStr] = (window.activeCalendarMonth || new Date().toISOString().slice(0, 7)).split("-");
  const activeYear = parseInt(activeYearStr, 10);
  const activeMonthIndex = parseInt(activeMonthStr, 10) - 1;

  if (titleHeader) {
    const monthName = new Date(activeYear, activeMonthIndex, 1).toLocaleString("default", { month: "long" });
    titleHeader.innerText = `${monthName} ${activeYear} Walk Duration Calendar`;
  }

  const dailyTotals = {};
  records.forEach(item => {
    const logData = item.data || item;
    const logDate = logData.date;
    if (!logDate || !logDate.startsWith(window.activeCalendarMonth)) return;

    const walkMins = parseFloat(logData.selfCare?.walkMinutes || 0);
    if (walkMins > 0) {
      dailyTotals[logDate] = (dailyTotals[logDate] || 0) + walkMins;
    }
  });

  renderSummaryCalendarGrid(grid, activeYear, activeMonthIndex, dailyTotals, "mins", "#e67e22");
}

// Render Sleep Calendar
// Dates (YYYY-MM-DD) on which any solid food (checked/with amount, or in a soup) was logged
function getSolidFoodDays(records) {
  const days = new Set();
  records.forEach(item => {
    const d = item.data || item;
    if (!d.date) return;
    const hasFood = Array.isArray(d.foods) && d.foods.some(f =>
      f && (f.checked === true || (f.amount !== undefined && f.amount !== null && String(f.amount).trim() !== "")));
    const hasSoup = Array.isArray(d.soups) && d.soups.some(sp =>
      sp && Array.isArray(sp.ingredients) && sp.ingredients.length > 0);
    if (hasFood || hasSoup) days.add(d.date);
  });
  return days;
}

function renderSolidFoodCalendar(solidDays) {
  const grid = document.getElementById("calendar-grid");
  const titleHeader = document.getElementById("calendar-title");
  if (!grid) return;
  grid.innerHTML = "";

  const [activeYearStr, activeMonthStr] = (window.activeCalendarMonth || new Date().toISOString().slice(0, 7)).split("-");
  const activeYear = parseInt(activeYearStr, 10);
  const activeMonthIndex = parseInt(activeMonthStr, 10) - 1;

  if (titleHeader) {
    const monthName = new Date(activeYear, activeMonthIndex, 1).toLocaleString("default", { month: "long" });
    titleHeader.innerText = `${monthName} ${activeYear} Solid Food Calendar`;
  }

  const dailyTotals = {};
  solidDays.forEach(d => { dailyTotals[d] = 1; });
  renderSummaryCalendarGrid(grid, activeYear, activeMonthIndex, dailyTotals, "", "#2ecc71", () => "Solids");
}

function renderSleepCalendar(startDate, endDate, records) {
  const grid = document.getElementById("calendar-grid");
  const titleHeader = document.getElementById("calendar-title");
  if (!grid) return;
  grid.innerHTML = "";

  const [activeYearStr, activeMonthStr] = (window.activeCalendarMonth || new Date().toISOString().slice(0, 7)).split("-");
  const activeYear = parseInt(activeYearStr, 10);
  const activeMonthIndex = parseInt(activeMonthStr, 10) - 1;

  if (titleHeader) {
    const monthName = new Date(activeYear, activeMonthIndex, 1).toLocaleString("default", { month: "long" });
    titleHeader.innerText = `${monthName} ${activeYear} Sleep Calendar`;
  }

  const dailyTotals = {};
  records.forEach(item => {
    const logData = item.data || item;
    const logDate = logData.date;
    if (!logDate || !logDate.startsWith(window.activeCalendarMonth)) return;

    const sleepHrs = parseFloat(logData.selfCare?.sleepHours || 0);
    if (sleepHrs > 0) {
      dailyTotals[logDate] = (dailyTotals[logDate] || 0) + sleepHrs;
    }
  });

  renderSummaryCalendarGrid(grid, activeYear, activeMonthIndex, dailyTotals, "hrs", "#9b59b6");
}



function createMedRow(sectionPrefix, initialData = {}) {
  initialData = escapeHtml(initialData);
  const row = document.createElement("div");
  row.className = `${sectionPrefix}-row dynamic-med-row`;
  row.setAttribute("data-section", sectionPrefix);
  
  row.style.cssText = "display: grid; grid-template-columns: 2fr 1.5fr 1fr 2fr 1.875rem; gap: 10px; align-items: center; width: 100%;";

  const state = initialData.active || "checked";
  let btnIcon = "✓";
  let btnBg = "#27ae60";

  if (state === "discontinued") {
    btnIcon = "✕";
    btnBg = "#8e44ad";
  } else if (state === "unchecked") {
    btnIcon = "";
    btnBg = "#bdc3c7";
  }

  row.innerHTML = `
    <input type="text" class="${sectionPrefix}-name med-name" placeholder="Name" value="${initialData.name || ''}" style="padding: 6px 8px; border: 1px solid var(--border-strong); border-radius: 4px; font-size: 0.85rem; width: 100%; box-sizing: border-box; margin: 0;" />
    <input type="text" class="${sectionPrefix}-dosage med-dosage" placeholder="" value="${initialData.dosage || ''}" style="padding: 6px 8px; border: 1px solid var(--border-strong); border-radius: 4px; font-size: 0.85rem; width: 100%; box-sizing: border-box; margin: 0;" />
    
    <div style="display: flex; justify-content: center; align-items: center;">
      <button type="button" class="${sectionPrefix}-active-toggle med-toggle" data-state="${state}" style="background: ${btnBg}; color: white; border: none; border-radius: 4px; width: 1.625rem; height: 1.625rem; font-weight: bold; cursor: pointer; display: flex; align-items: center; justify-content: center; font-size: 0.8rem; padding: 0; margin: 0;">
        ${btnIcon}
      </button>
    </div>

    <input type="text" class="${sectionPrefix}-notes med-notes" placeholder="Notes..." value="${initialData.notes || ''}" style="padding: 6px 8px; border: 1px solid var(--border-strong); border-radius: 4px; font-size: 0.85rem; width: 100%; box-sizing: border-box; margin: 0;" />
    
    <button type="button" class="remove-med-btn" style="background: #e74c3c; color: white; border: none; border-radius: 4px; height: 1.75rem; width: 1.875rem; font-size: 0.8rem; cursor: pointer; margin: 0; display: flex; align-items: center; justify-content: center;">✕</button>
  `;

  return row;
}

// Event delegation for remove buttons and toggle buttons inside med lists
document.addEventListener("click", (e) => {
  if (e.target.classList.contains("remove-med-btn")) {
    const row = e.target.closest(".morning-med-row, .evening-med-row, .bedtime-med-row");
    if (row) row.remove();
  }

  if (e.target.classList.contains("morning-med-active-toggle") || e.target.classList.contains("evening-med-active-toggle") || e.target.classList.contains("bedtime-med-active-toggle")) {
    const btn = e.target;
    const currentState = btn.getAttribute("data-state");

    if (currentState === "checked") {
      btn.setAttribute("data-state", "discontinued");
      btn.style.background = "#8e44ad"; // not red, so it isn't mistaken for the delete button
      btn.textContent = "✕";
    } else if (currentState === "discontinued") {
      btn.setAttribute("data-state", "unchecked");
      btn.style.background = "#bdc3c7";
      btn.textContent = "";
    } else {
      btn.setAttribute("data-state", "checked");
      btn.style.background = "#27ae60";
      btn.textContent = "✓";
      fillEntryTime(getEntryTimeInput(btn));
    }
  }
});


// Default med lists. Each load gets a number, so a slow one can't add its rows to a form
// that has since been reset or filled from a saved log.
let medLoadNumber = 0;
let medLoad = Promise.resolve(false); // resolves to true once the saved lists were read
let currentMedicineLists = null;      // the saved default lists, or null if not known

export function loadUserMedications() {
  medLoad = readUserMedications(++medLoadNumber);
  return medLoad;
}

async function readUserMedications(loadNumber) {
  const user = currentUser || auth.currentUser;
  if (!user) return false;

  const morningList = document.getElementById("morning-meds-list");
  const eveningList = document.getElementById("evening-meds-list");
  const bedtimeList = document.getElementById("bedtime-meds-list");

  if (morningList) morningList.innerHTML = "";
  if (eveningList) eveningList.innerHTML = "";
  if (bedtimeList) bedtimeList.innerHTML = "";

  try {
    const docRef = doc(db, "users", user.uid, "logs", "medication_settings");
    const docSnap = await getDoc(docRef);
    if (currentUser === user) currentMedicineLists = docSnap.exists() ? docSnap.data() : null;
    if (loadNumber !== medLoadNumber) return false;

    if (docSnap.exists()) {
      const data = docSnap.data();

      if (morningList && Array.isArray(data.morningMeds)) {
        data.morningMeds.forEach(med => {
          // Pass empty dosage and notes for daily log entry
          morningList.appendChild(createMedRow("morning-med", {
            name: med.name,
            active: med.active,
            dosage: "",
            notes: ""
          }));
        });
      }

      if (eveningList && Array.isArray(data.eveningMeds)) {
        data.eveningMeds.forEach(med => {
          eveningList.appendChild(createMedRow("evening-med", {
            name: med.name,
            active: med.active,
            dosage: "",
            notes: ""
          }));
        });
      }

      if (bedtimeList && Array.isArray(data.bedtimeMeds)) {
        data.bedtimeMeds.forEach(med => {
          bedtimeList.appendChild(createMedRow("bedtime-med", {
            name: med.name,
            active: med.active,
            dosage: "",
            notes: ""
          }));
        });
      }
    }
    return true;
  } catch (err) {
    console.error("Error loading persistent medication settings:", err);
    return false;
  }
}

// Save current medication UI inputs to user's subcollection
export async function saveMedicationsToFirebase() {
  const user = auth.currentUser;
  if (!user) return;

  // While an old log is open the rows are that log's, not the defaults. And if the saved
  // lists couldn't be read, saving now would replace them with only what's on screen.
  if (editingDocIdInput.value || !(await medLoad) || editingDocIdInput.value || auth.currentUser !== user) return;

  const parseMasterRows = (prefix) => {
    const list = [];
    document.querySelectorAll(`.${prefix}-row`).forEach(row => {
      const name = row.querySelector(".med-name")?.value.trim() || "";
      const active = row.querySelector(".med-toggle")?.getAttribute("data-state") || "checked";

      // Only save if there's a name listed
      if (name) {
        list.push({ name, active });
      }
    });
    return list;
  };

  currentMedicineLists = {
    morningMeds: parseMasterRows("morning-med"),
    eveningMeds: parseMasterRows("evening-med"),
    bedtimeMeds: parseMasterRows("bedtime-med")
  };

  try {
    const medDocRef = doc(db, "users", user.uid, "logs", "medication_settings");
    await setDoc(medDocRef, currentMedicineLists, { merge: true });
  } catch (err) {
    console.error("Error auto-saving medication template:", err);
  }
}


// Marking a med ✕ or deleting it in the newest log is a change to what is taken now, so it
// carries over to the default lists. Older logs only record what happened back then.
async function applyLogChangesToDefaults(logId, before, after) {
  const user = currentUser;
  if (!user || !before || allPastRecords.some(r => r.docId !== logId && r.data.date > after.date)) return;

  const nameKey = med => med.name.trim().toLowerCase();
  const changes = {};
  ["morningMeds", "eveningMeds", "bedtimeMeds"].forEach(key => {
    const afterMeds = new Map(listedMedicines({ [key]: after[key] }).map(med => [nameKey(med), med]));
    listedMedicines({ [key]: before[key] }).forEach(med => {
      const now = afterMeds.get(nameKey(med));
      if (!now) (changes[key] ||= new Map()).set(nameKey(med), null);
      else if (now.active !== (med.active || "checked")) (changes[key] ||= new Map()).set(nameKey(med), now.active);
    });
  });
  if (!Object.keys(changes).length) return;

  try {
    const ref = doc(db, "users", user.uid, "logs", "medication_settings");
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    const updated = {};
    Object.entries(changes).forEach(([key, byName]) => {
      updated[key] = (snap.data()[key] || [])
        .filter(med => byName.get(nameKey(med)) !== null)
        .map(med => byName.has(nameKey(med)) ? { ...med, active: byName.get(nameKey(med)) } : med);
    });
    await setDoc(ref, updated, { merge: true });
  } catch (err) {
    console.error("Error updating default medications:", err);
  }
}

// A med added while editing an old log joins the defaults; nothing else there changes
async function addMedToDefaults(row) {
  const user = auth.currentUser;
  const name = row.querySelector(".med-name").value.trim();
  if (!user || !name) return;
  const active = row.querySelector(".med-toggle").dataset.state;
  const key = { "morning-med": "morningMeds", "evening-med": "eveningMeds", "bedtime-med": "bedtimeMeds" }[row.dataset.section];

  try {
    const ref = doc(db, "users", user.uid, "logs", "medication_settings");
    const snap = await getDoc(ref);
    // If this same row was just added under another spelling, the new one replaces it
    const list = ((snap.exists() && snap.data()[key]) || []).filter(med => med.name !== row.dataset.addedToDefaults);
    if (list.some(med => med.name.trim().toLowerCase() === name.toLowerCase())) {
      if (row.dataset.addedToDefaults) await setDoc(ref, { [key]: list }, { merge: true });
      return;
    }
    row.dataset.addedToDefaults = name;
    const updated = [...list, { name, active }];
    await setDoc(ref, { [key]: updated }, { merge: true });
    currentMedicineLists = { ...(snap.exists() ? snap.data() : {}), [key]: updated };
  } catch (err) {
    console.error("Error adding medication to defaults:", err);
  }
}

document.addEventListener("DOMContentLoaded", () => {
  // Add Medication Button Listeners
  document.getElementById("add-morning-med-btn")?.addEventListener("click", () => {
    const morningList = document.getElementById("morning-meds-list");
    if (morningList) {
      morningList.appendChild(createMedRow("morning-med"));
      saveMedicationsToFirebase();
    }
  });

  document.getElementById("add-evening-med-btn")?.addEventListener("click", () => {
    const eveningList = document.getElementById("evening-meds-list");
    if (eveningList) {
      eveningList.appendChild(createMedRow("evening-med"));
      saveMedicationsToFirebase();
    }
  });

  document.getElementById("add-bedtime-med-btn")?.addEventListener("click", () => {
    const bedtimeList = document.getElementById("bedtime-meds-list");
    if (bedtimeList) {
      bedtimeList.appendChild(createMedRow("bedtime-med"));
      saveMedicationsToFirebase();
    }
  });

  // Handle Input Changes & Removals
  document.addEventListener("change", (e) => {
    const row = e.target.closest(".dynamic-med-row");
    if (!row) return;
    if (!editingDocIdInput.value) saveMedicationsToFirebase();
    else if (e.target.classList.contains("med-name")) addMedToDefaults(row);
  });

  document.addEventListener("click", (e) => {
    if (e.target.classList.contains("remove-med-btn")) {
      const row = e.target.closest(".dynamic-med-row");
      if (row) {
        row.remove();
        saveMedicationsToFirebase();
      }
    }
    if (e.target.classList.contains("med-toggle")) saveMedicationsToFirebase();
  });
});


/*

  document.getElementById("clear-all-records-btn")?.addEventListener("click", () => {
    if (confirm("Are you sure you want to delete ALL logged records?")) {
      localStorage.removeItem("careRecords"); // Adjust key to match your localStorage key
      window.allRecords = [];
      if (typeof allPastRecords !== "undefined") allPastRecords = [];
      
      // Refresh views
      if (typeof applySearchAndFilter === "function") applySearchAndFilter();
      if (typeof renderAnalyticsChart === "function") renderAnalyticsChart();
      
      alert("All records cleared successfully.");
    }
  });

*/