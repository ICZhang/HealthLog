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
window.activeAnalyticsTab = "pain";
let editingSoupIndex = null;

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
    logList.innerHTML = `<li style="color: #888; font-size: 0.9rem;">No matching care records found.</li>`;
    return;
  }

  records.forEach(({ docId, data }) => {
    const li = document.createElement("li");
    li.style.cssText = "background: #f9f9f9; border: 1px solid #e0e0e0; border-radius: 6px; padding: 12px; margin-bottom: 10px; list-style: none;";
    
    li.innerHTML = `
     <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: nowrap; gap: 4px;">
      <strong>📅 ${data.date} at ${formatTo12Hour(data.time)}</strong>
        <div style="display: flex; gap: 4px; flex-shrink: 0;">
          <button type="button" class="view-log-btn" style="width: auto; padding: 3px 6px; font-size: 0.75rem; margin:0; background: #2ecc71;">View</button>
          <button type="button" class="edit-log-btn" style="width: auto; padding: 3px 6px; font-size: 0.75rem; margin:0; background: #4A90E2;">Edit</button>
          <button type="button" class="delete-log-btn" style="width: auto; padding: 3px 6px; font-size: 0.75rem; margin:0; background: #e74c3c;">Delete</button>
        </div>
      </div>
      <p style="margin: 6px 0; font-size: 0.9rem; color: #444;">
        <strong>BMs:</strong> ${data.bowelMovements ? data.bowelMovements.length : 0} logged | 
        <strong>Warm Water:</strong> ${Array.isArray(data.warmWater) ? data.warmWater.length : 0} entries
      </p>
      ${data.notes ? `<p style="margin: 4px 0; font-size: 0.85rem; color: #666; font-style: italic;">"${data.notes.slice(0, 60)}..."</p>` : ''}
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
  document.getElementById("auth-title").textContent = isSignUp ? "Sign Up" : "Sign In";
  document.getElementById("auth-btn").textContent = isSignUp ? "Sign Up" : "Sign In";
  
  // Toggle Forgot Password visibility based on mode
  const forgotBtn = document.getElementById("forgot-password-link");
  if (forgotBtn) forgotBtn.style.display = isSignUp ? "none" : "inline";

  document.getElementById("toggle-wrapper").innerHTML = isSignUp 
    ? `Already have an account? <span class="toggle-link" id="toggle-auth" style="color: #4A90E2; cursor: pointer; text-decoration: underline;">Sign In</span>`
    : `Don't have an account? <span class="toggle-link" id="toggle-auth" style="color: #4A90E2; cursor: pointer; text-decoration: underline;">Sign Up</span>`;
}
  
document.getElementById("toggle-wrapper")?.addEventListener("click", (e) => {
    if (e.target && e.target.id === "toggle-auth") {
        handleAuthToggle();
    }
});

// Forgot Password Listener
document.getElementById("auth-card")?.addEventListener("click", async (e) => {
  if (e.target && e.target.id === "forgot-password-link") {
    const emailVal = document.getElementById("email")?.value.trim();
    const errorMsg = document.getElementById("error-msg");

    if (!emailVal) {
      alert("Please enter your email address in the email field first.");
      return;
    }

    try {
      await sendPasswordResetEmail(auth, emailVal);
      alert(`Password reset email sent to ${emailVal}. \n\nNote: Please check your spam or junk folder if you don't see it in your inbox!`);
    } catch (err) {
      console.error("Reset Error:", err);
      if (errorMsg) errorMsg.textContent = err.message.replace("Firebase: ", "");
    }
  }
});

// Authentication State Tracker
onAuthStateChanged(auth, (user) => {
  if (user) {
    currentUser = user;
    userEmailEl.textContent = user.email;
    document.getElementById("dashboard").classList.remove("hidden");
    document.getElementById("auth-card")?.classList.add("hidden");
    
    resetForm();
    loadPastRecords(user.uid);
  } else {
    currentUser = null;
    if (unsubscribeLogs) unsubscribeLogs();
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
  tabPastBtn.style.backgroundColor = "#4A90E2";
  tabNewBtn.style.backgroundColor = "#888";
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
  const errorMsg = document.getElementById("error-msg");
  
  errorMsg.textContent = "";

  try {
    if (isSignUp) {
      await createUserWithEmailAndPassword(auth, emailVal, passwordVal);
    } else {
      await signInWithEmailAndPassword(auth, emailVal, passwordVal);
    }
  } catch (err) {
    console.error("Auth Error:", err);
    errorMsg.textContent = err.message.replace("Firebase: ", "");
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
      <span class="water-label" style="font-size: 0.85rem; font-weight: bold; width: 75px; text-align: left;">1st Cup:</span>
      <input type="time" class="water-time" value="${data.time || ''}" style="flex: 1; margin: 0; width: 100%; text-align: center;" />
      <button type="button" class="remove-row-btn" style="background: #e74c3c; width: 28px; height: 28px; padding: 0; font-size: 0.8rem; margin: 0; display: flex; align-items: center; justify-content: center;">X</button>
    `;
    
    row.querySelector(".remove-row-btn").addEventListener("click", () => {
      row.remove();
      updateWaterRowLabels();
    });
  
    waterContainer.appendChild(row);
    updateWaterRowLabels();
}

function addHerbalRow(data = {}) {
  const row = document.createElement("div");
  row.className = "dynamic-row herbal-row";
  row.style.cssText = "display: flex; gap: 8px; margin-bottom: 6px; align-items: center;";
  
  row.innerHTML = `
    <input type="text" class="herbal-name" placeholder="Medicine Name" value="${data.name || ''}" style="flex: 2; margin: 0;" />
    <input type="time" class="herbal-time" value="${data.time || ''}" style="width: 130px; margin: 0;" />
    <button type="button" class="remove-row-btn" style="background: #e74c3c; width: auto; padding: 4px 8px; font-size: 0.8rem; margin: 0;">X</button>
  `;
  
  row.querySelector(".remove-row-btn").addEventListener("click", () => row.remove());
  herbalContainer.appendChild(row);
}

function addEnteragramRow(data = {}) {
  const row = document.createElement("div");
  row.className = "dynamic-row enteragram-row";
  row.style.cssText = "display: flex; gap: 8px; margin-bottom: 6px; align-items: center;";
  
  row.innerHTML = `
    <input type="text" class="enteragram-dose" placeholder="Dose (e.g. 1 scoop / 5mg)" value="${data.dose || ''}" style="flex: 1; margin: 0;" />
    <input type="time" class="enteragram-time" value="${data.time || ''}" style="width: 130px; margin: 0;" />
    <button type="button" class="remove-row-btn" style="background: #e74c3c; width: auto; padding: 4px 8px; font-size: 0.8rem; margin: 0;">X</button>
  `;
  
  row.querySelector(".remove-row-btn").addEventListener("click", () => row.remove());
  enteragramContainer.appendChild(row);
}

function addBmRow(data = {}) {
  const row = document.createElement("div");
  row.className = "dynamic-row bm-row";
  row.style.cssText = "border: 1px solid #eee; padding: 8px; border-radius: 6px; margin-bottom: 8px; background: #fafafa;";
  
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
  bmContainer.appendChild(row);
  renderHandwashRows();
}

function addTextRow(container, className, placeholder, value = "") {
  const row = document.createElement("div");
  row.className = `dynamic-row ${className}`;
  row.style.cssText = "display: flex; gap: 8px; margin-bottom: 6px;";
  row.innerHTML = `
    <input type="text" class="row-input" placeholder="${placeholder}" value="${value}" style="flex: 1; margin: 0; font-size: 0.85rem;" />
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
      <input type="number" class="formula-amount" value="${amountValue}" style="flex: 1; min-width: 0; padding: 6px; border: 1px solid #ccc; border-radius: 4px; font-size: 1rem; box-sizing: border-box;" />
  
      <!-- Time Input (Fixed Width to Match Enteragram) -->
      <input type="time" class="formula-time" value="${timeValue}" style="width: 130px; padding: 6px; border: 1px solid #ccc; border-radius: 4px; font-size: 0.85rem; text-align: center; box-sizing: border-box; flex-shrink: 0;" />
  
      <!-- Delete Button -->
      <button type="button" class="remove-row-btn" style="background: #e74c3c; color: white; border: none; border-radius: 4px; width: 28px; height: 28px; font-size: 0.8rem; font-weight: bold; cursor: pointer; display: flex; align-items: center; justify-content: center; flex-shrink: 0;">X</button>
    `;
  
    row.querySelector(".remove-row-btn").addEventListener("click", () => row.remove());
    formulaContainer.appendChild(row);
}

// Event Listeners for Adding Rows
addBmBtn?.addEventListener("click", () => addBmRow());
addFormulaBtn?.addEventListener("click", () => addFormulaRow());
addActivityBtn?.addEventListener("click", () => addTextRow(activitiesContainer, "activity-row", "Activity Details"));
addWaterBtn?.addEventListener("click", () => addWaterRow());
addHerbalBtn?.addEventListener("click", () => addHerbalRow());
addEnteragramBtn?.addEventListener("click", () => addEnteragramRow());
addPainBtn?.addEventListener("click", () => addPainRow());
addMoodBtn?.addEventListener("click", () => addMoodRow());
addBehaviorBtn?.addEventListener("click", () => addBehaviorRow());
addCromolynBtn?.addEventListener("click", () => addCromolynRow());

async function resetForm() {
  logForm.reset();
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
    if (time) waterData.push({ time });
  });

  const formulaEntries = [];
  document.querySelectorAll(".formula-row").forEach(row => {
    const amountInput = row.querySelector(".formula-amount");
    const timeInput = row.querySelector(".formula-time");
    if (amountInput || timeInput) {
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

    /*
    // Auto-fill time logic (if active)
    const now = new Date();
    const currentTime = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const timeInputs = logForm.querySelectorAll('input[type="time"]');
    timeInputs.forEach(input => {
      if (!input.value) {
        input.value = currentTime;
      }
    });
    */

    // 3. Collect data and perform write
    const logData = getFormData();
    const editingId = editingDocIdInput.value;

    if (editingId) {
      await setDoc(doc(db, "users", currentUser.uid, "logs", editingId), logData, { merge: true });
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
    data.warmWater.forEach(w => addWaterRow(w));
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
    addCromolynRow();
  }

  formulaContainer.innerHTML = "";
  if (data.formulaHydration && data.formulaHydration.length > 0) {
    data.formulaHydration.forEach(f => {
      if (typeof f === "object" && f !== null) {
        addFormulaRow(f);
      } else {
        addFormulaRow({ amount: f, time: "" });
      }
    });
  } else {
    addFormulaRow();
  }

  activitiesContainer.innerHTML = "";
  if (data.activities && data.activities.length > 0) {
    data.activities.forEach(a => addTextRow(activitiesContainer, "activity-row", "Activity Details", a));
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

  if (data.enzymes) {
    document.getElementById("enzyme-no-fenol").checked = !!data.enzymes.noFenol?.checked;
    document.getElementById("enzyme-no-fenol-notes").value = data.enzymes.noFenol?.notes || "";
    document.getElementById("enzyme-carb-dgts").checked = !!data.enzymes.carbDgts?.checked;
    document.getElementById("enzyme-carb-dgts-notes").value = data.enzymes.carbDgts?.notes || "";
    document.getElementById("enzyme-chew").checked = !!data.enzymes.chew?.checked;
    document.getElementById("enzyme-chew-notes").value = data.enzymes.chew?.notes || "";
  }
  applyCustomEnzymeValues(data.enzymes || {});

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

  // 1. Reset existing food grid checkboxes and amount inputs
  document.querySelectorAll("#foods-grid .food-row").forEach(row => {
    const checkbox = row.querySelector("input[type='checkbox']");
    const amountInput = row.querySelector("input[name='food-amount'], input[type='text'], input[type='number']");
    if (checkbox) checkbox.checked = false;
    if (amountInput) amountInput.value = "";
  });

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
          const newRow = createFoodRowElement(foodName, foodUnit, rawAmount, isChecked, false);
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
  if (data.selfCare) {
    document.getElementById("sc-brush-morning").checked = !!data.selfCare.brushTeeth?.morning;
    document.getElementById("sc-brush-evening").checked = !!data.selfCare.brushTeeth?.evening;

    // Handle Floss Teeth dropdown & "Other" text box
    const flossVal = data.selfCare.flossTeeth || "";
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

    document.getElementById("sc-walk-minutes").value = data.selfCare.walkMinutes || "";
    document.getElementById("sc-sleep-hours").value = data.selfCare.sleepHours || "";
  
    renderHandwashRows();
    if (Array.isArray(data.selfCare.washHandsAfterBm)) {
      data.selfCare.washHandsAfterBm.forEach((val, index) => {
        if (val) {
          const radio = document.querySelector(`input[name="handwash_bm_${index}"][value="${val}"]`);
          if (radio) radio.checked = true;
        }
      });
    }
  }

  const specialInstructionsEl = document.getElementById("special-instructions-input");
  const dayNotesEl = document.getElementById("day-notes");

  document.getElementById("day-summary-select").value = data.daySummary || "";
  if (dayNotesEl) dayNotesEl.value = data.notes || "";
  if (specialInstructionsEl) specialInstructionsEl.value = data.specialInstructions || "";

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
        <option value="Severe Pain" ${data.level === 'Severe Pain' ? 'selected' : ''}>Severe pain</option>
        </select>
        <input type="time" class="pain-time" value="${data.time || ''}" style="width: 130px; margin: 0; text-align: center;" />
        <button type="button" class="remove-row-btn" style="background: #e74c3c; width: 28px; height: 28px; padding: 0; font-size: 0.8rem; margin: 0; display: flex; align-items: center; justify-content: center;">X</button>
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
      <input type="time" class="mood-time" value="${data.time || ''}" style="width: 130px; margin: 0; text-align: center;" />
      <button type="button" class="remove-row-btn" style="background: #e74c3c; width: 28px; height: 28px; padding: 0; font-size: 0.8rem; margin: 0; display: flex; align-items: center; justify-content: center;">X</button>
    `;
    
    row.querySelector(".remove-row-btn").addEventListener("click", () => row.remove());
    moodContainer.appendChild(row);
  }

// Behavior Row Generator
function addBehaviorRow(data = {}) {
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
          <button type="button" class="reset-dropdown-btn" title="Back to dropdown" style="width: 28px; padding: 0; background: #888;">↺</button>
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
      <input type="time" class="behavior-time" value="${data.time || ''}" style="width: 130px; margin: 0; text-align: center;" />
      <button type="button" class="remove-row-btn" style="background: #e74c3c; width: 28px; height: 28px; padding: 0; font-size: 0.8rem; margin: 0; display: flex; align-items: center; justify-content: center;">X</button>
    `;
  
    const wrapper = row.querySelector(".behavior-input-wrapper");
  
    // Handle switching to text input when "Other" is selected
    row.addEventListener("change", (e) => {
      if (e.target.classList.contains("behavior-type") && e.target.value === "Other") {
        wrapper.innerHTML = `
          <input type="text" class="behavior-custom" placeholder="Specify behavior..." style="flex: 1; margin: 0;" />
          <button type="button" class="reset-dropdown-btn" title="Back to dropdown" style="width: 28px; padding: 0; background: #888;">↺</button>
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
    const row = document.createElement("div");
    row.className = "dynamic-row cromolyn-row";
    row.style.cssText = "display: flex; gap: 8px; margin-bottom: 6px; align-items: center;";
  
    row.innerHTML = `
      <input type="text" class="cromolyn-name" placeholder="Medicine Name" value="${data.name || 'Cromolyn'}" style="flex: 1; margin: 0;" />
      <input type="time" class="cromolyn-time" value="${data.time || ''}" style="width: 130px; margin: 0; text-align: center;" />
      <button type="button" class="remove-row-btn" style="background: #e74c3c; width: 28px; height: 28px; padding: 0; font-size: 0.8rem; margin: 0; display: flex; align-items: center; justify-content: center;">X</button>
    `;
  
    row.querySelector(".remove-row-btn").addEventListener("click", () => row.remove());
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
  
    return `${timeStr ? `<div style="margin-bottom: 4px; font-size: 0.85rem; color: #666;">${timeStr}</div>` : ''}${items}`;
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
        <h3 style="margin: 0; color: #2c3e50; font-size: 1.3rem;">📅 Care Log Summary</h3>
        <p style="margin: 6px 0 0 0; color: #555; font-size: 0.95rem; font-weight: bold;">
            Date: <span style="font-weight: normal; color: #333;">${data.date || 'N/A'}</span>
        </p>
        <p style="margin: 2px 0 0 0; color: #555; font-size: 0.9rem;">
            Log Entry Time: <span style="font-weight: normal; color: #333;">${formatTo12Hour(data.time)}</span>
        </p>
    </div>
    <hr style="border: 0; border-top: 1px solid #eee; margin: 10px 0 15px 0;" />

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
              ingredientsMarkup = '<div style="margin-left: 15px; color: #777;">No ingredients listed</div>';
            }

            return `<li><strong>${s.name}</strong>${createdTimeStr}${consumedTimeStr}${ingredientsMarkup}</li>`;
          }).join('') 
        : '<li>None recorded</li>'
      }
    </ul>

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
    <div style="white-space: pre-line; margin: 0; color: #333;">${(data.notes || 'No extra notes.').trim()}</div>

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
    [tabNewBtn, tabPastBtn, openAnalyticsBtn].forEach(btn => {
        if (btn) {
            btn.style.backgroundColor = (btn === activeBtn) ? "#4A90E2" : "#888";
        }
    });
}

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
    renderAnalyticsChart();
});
  
  document.getElementById("analytics-end-date")?.addEventListener("change", () => {
    window.activeCalendarMonth = null;
    renderAnalyticsChart();
});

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
        btn.style.border = "1px solid #ccc";
        btn.style.cursor = "pointer";

        if (mKey === window.activeCalendarMonth) {
          btn.style.backgroundColor = "#2c3e50";
          btn.style.color = "#ffffff";
          btn.style.fontWeight = "bold";
        } else {
          btn.style.backgroundColor = "#ffffff";
          btn.style.color = "#333333";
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
    cell.style.border = "1px solid #e0e0e0";
    cell.style.borderRadius = "4px";
    cell.style.padding = "4px 2px";
    cell.style.minHeight = "55px";
    cell.style.backgroundColor = "#ffffff";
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
      badge.style.fontSize = "0.65rem";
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
      if (v > 0) by[date] = v;
    } else if (view === "sleep") {
      const v = parseFloat(d.selfCare?.sleepHours || 0);
      if (v > 0) by[date] = v;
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
      <select id="avg-mode" style="padding: 4px 8px; border: 1px solid #ccc; border-radius: 4px;">
        <option value="month">Entire month</option>
        <option value="range">Date range</option>
      </select>
      <span id="avg-month-wrap"><input type="month" id="avg-month" style="padding: 4px 8px; border: 1px solid #ccc; border-radius: 4px;" /></span>
      <span id="avg-range-wrap" style="display: none; align-items: center; gap: 6px;">
        <input type="date" id="avg-start" style="padding: 4px 8px; border: 1px solid #ccc; border-radius: 4px;" />
        <span>to</span>
        <input type="date" id="avg-end" style="padding: 4px 8px; border: 1px solid #ccc; border-radius: 4px;" />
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

  const showError = msg => { resultEl.innerHTML = `<span style="color: #c0392b;">${msg}</span>`; };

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
      <div style="font-size: 1.4rem; font-weight: bold; color: #2c3e50;">${avg} ${info.unit}/day</div>
      <div style="color: #555; margin-top: 4px;">${formatAvgDate(s)} – ${formatAvgDate(e)} · averaged over ${dayCount} day${dayCount === 1 ? "" : "s"} (${inRange.length} with entries)</div>
      ${notes.map(n => `<div style="color: #7f8c8d; font-size: 0.8rem; margin-top: 4px;">${n}</div>`).join("")}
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
(function setupSearchableViewSelect() {
  const select = document.getElementById("analytics-view-select");
  if (!select || select.dataset.searchable) return;
  select.dataset.searchable = "1";

  const wrap = document.createElement("div");
  wrap.style.cssText = "position: relative; width: 100%;";
  const input = document.createElement("input");
  input.type = "text";
  input.autocomplete = "off";
  input.placeholder = "Search analysis views...";
  input.style.cssText = "width: 100%; box-sizing: border-box; padding: 8px 12px; border-radius: 20px; border: 1px solid #2c3e50; background: #fff; font-weight: bold; font-size: 0.95rem; color: #2c3e50; margin: 0;";
  const list = document.createElement("div");
  list.style.cssText = "display: none; position: absolute; left: 0; right: 0; top: 100%; margin-top: 4px; max-height: 70vh; overflow-y: auto; background: #fff; border: 1px solid #2c3e50; border-radius: 8px; z-index: 50; box-shadow: 0 4px 12px rgba(0,0,0,0.15);";

  select.style.display = "none";
  select.parentNode.insertBefore(wrap, select);
  wrap.append(input, list, select);

  const options = Array.from(select.options).map(o => ({ value: o.value, label: o.textContent.trim() }));
  let highlighted = -1;
  let shown = [];

  const currentLabel = () => options.find(o => o.value === select.value)?.label || "";

  const render = (query) => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    shown = options.filter(o => words.every(w => o.label.toLowerCase().includes(w)));
    highlighted = shown.length ? 0 : -1;
    list.innerHTML = "";
    if (!shown.length) {
      const none = document.createElement("div");
      none.textContent = "No matching views";
      none.style.cssText = "padding: 4px 12px; color: #7f8c8d; font-size: 0.85rem;";
      list.appendChild(none);
      return;
    }
    shown.forEach((o, i) => {
      const item = document.createElement("div");
      item.textContent = o.label;
      item.dataset.index = i;
      item.style.cssText = "padding: 3px 12px; cursor: pointer; font-size: 0.85rem; line-height: 1.3; color: #2c3e50;" +
        (o.value === select.value ? " font-weight: bold;" : "");
      item.addEventListener("mousedown", (ev) => { ev.preventDefault(); choose(o); });
      item.addEventListener("mouseenter", () => { highlighted = i; paint(); });
      list.appendChild(item);
    });
    paint();
  };

  const paint = () => {
    Array.from(list.children).forEach((el, i) => {
      el.style.background = i === highlighted ? "#e8f0fe" : "#fff";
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
      list.children[highlighted]?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (shown[highlighted]) choose(shown[highlighted]);
    } else if (e.key === "Escape") {
      close();
      input.blur();
    }
  });
})();

async function renderAnalyticsChart() {
  const startDate = document.getElementById("analytics-start-date")?.value;
  const endDate = document.getElementById("analytics-end-date")?.value;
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

  const titleCard = chartTitle?.closest(".card") || chartTitle?.parentElement;
  const canvasCard = canvas?.closest(".card") || canvas?.parentElement;

  const viewSelect = document.getElementById("analytics-view-select");
  const activeView = viewSelect ? viewSelect.value : (window.activeAnalyticsTab || "pain");
  const records = window.allRecords || allPastRecords || [];

  // Toggle chart container visibility based on active view
  if (activeView === "food" || activeView === "foods" || activeView === "enzyme") {
    if (titleCard) titleCard.style.display = "none";
    if (canvasCard) canvasCard.style.display = "none";
    if (foodListContainer) foodListContainer.style.display = "block";
    
    await renderFirstFoodCalendar(startDate, endDate, records, activeView === "enzyme" ? "enzyme" : "food");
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

    const painCounts = { "No Pain": 0, "Minor Pain": 0, "Severe Pain": 0 };

    records.forEach(item => {
      const logData = item.data || item;
      if (!logData.date) return;
      if (startDate && logData.date < startDate) return;
      if (endDate && logData.date > endDate) return;

      (logData.painLogs || []).forEach(log => {
        const val = String(typeof log === "string" ? log : log.level || log.painLevel || "").toLowerCase();
        if (val.includes("severe")) painCounts["Severe Pain"]++;
        else if (val.includes("minor")) painCounts["Minor Pain"]++;
        else if (val.includes("no")) painCounts["No Pain"]++;
      });
    });

    drawChart(
      canvas, 
      ["No Pain", "Minor Pain", "Severe Pain"], 
      [painCounts["No Pain"], painCounts["Minor Pain"], painCounts["Severe Pain"]], 
      ["#2ecc71", "#f1c40f", "#e74c3c"],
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
      if (walkMins > 0) walkByDate[logDate] = walkMins;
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
      if (sleepHrs > 0) sleepByDate[logDate] = sleepHrs;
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
        backgroundColor: barColors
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
        btn.style.cssText = `padding: 4px 10px; font-size: 0.8rem; border-radius: 4px; border: 1px solid #ccc; cursor: pointer; background-color: ${mKey === window.activeCalendarMonth ? '#8e44ad' : '#ffffff'}; color: ${mKey === window.activeCalendarMonth ? '#ffffff' : '#333333'}; font-weight: ${mKey === window.activeCalendarMonth ? 'bold' : 'normal'};`;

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
    cell.style.cssText = "border: 1px solid #e0e0e0; border-radius: 4px; padding: 4px 2px; min-height: 55px; background-color: #ffffff; display: flex; flex-direction: column; align-items: center;";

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
      
      noBmBadge.style.cssText = `background-color: ${noBmColor}; color: #fff; border-radius: 3px; padding: 1px 3px; font-size: 0.65rem; font-weight: 600; white-space: nowrap;`;
      noBmBadge.innerText = "No BM";
      noBmBadge.title = "No Bowel Movements recorded for this day";
      container.appendChild(noBmBadge);
    } else {
      // IF ENTRIES EXIST: Render standard type badges
      entries.forEach(entry => {
        const badge = document.createElement("span");
        const typeNum = parseInt(entry.type, 10);
        const typeColor = BM_TYPE_COLORS[typeNum] || "#8e44ad";
        
        badge.style.cssText = `background-color: ${typeColor}; color: ${typeColor === "#f1c40f" ? "#333" : "#fff"}; border-radius: 3px; padding: 1px 3px; font-size: 0.65rem; font-weight: 600; white-space: nowrap; cursor: pointer;`;
        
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

// Helper to fetch current array of custom foods from Firestore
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
  }
  return [];
}

// Load custom foods into DOM
export async function loadUserCustomFoods() {
  const foodsContainer = document.getElementById("foods-grid");
  if (!foodsContainer) return;

  const customFoods = await getStoredCustomFoods();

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
  return "custom_" + name.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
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
  const list = await getStoredCustomEnzymes();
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
      const list = (await getStoredCustomEnzymes()).filter(e => !keys.has(enzymeKey(e.name)));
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

      checkedInputs.forEach(input => {
        const foodName = input.value;
        const row = input.closest(".food-row");

        const isCustom = customFoods.some(f => f.name.toLowerCase() === foodName.toLowerCase());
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

      checkedInputs.forEach(input => {
        const row = input.closest(".food-row");
        if (!row) return;

        const foodName = input.value;
        const nowHighlighted = row.classList.toggle("new-food-highlight");

        const customIndex = customFoods.findIndex(f => f.name.toLowerCase() === foodName.toLowerCase());

        if (customIndex !== -1) {
          if (!nowHighlighted && !customFoods[customIndex].isCustom) {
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
    cell.style.cssText = "border: 1px solid #e0e0e0; border-radius: 4px; padding: 4px 2px; min-height: 55px; background: #fff; display: flex; flex-direction: column; align-items: center;";

    const numSpan = document.createElement("span");
    numSpan.style.cssText = "font-weight: bold; font-size: 0.8rem; margin-bottom: 3px;";
    numSpan.innerText = d;
    cell.appendChild(numSpan);

    if (total > 0) {
      const badge = document.createElement("span");
      badge.style.cssText = `background-color: ${badgeColor}; color: #fff; border-radius: 3px; padding: 1px 4px; font-size: 0.65rem; font-weight: 600; white-space: nowrap;`;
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
    btn.style.cssText = "padding: 4px 10px; font-size: 0.8rem; border-radius: 4px; border: 1px solid #ccc; cursor: pointer;";

    if (mKey === window.activeCalendarMonth) {
      btn.style.backgroundColor = "#2c3e50";
      btn.style.color = "#ffffff";
      btn.style.fontWeight = "bold";
    } else {
      btn.style.backgroundColor = "#ffffff";
      btn.style.color = "#333333";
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
        btn.style.border = "1px solid #ccc";
        btn.style.cursor = "pointer";

        if (mKey === window.activeCalendarMonth) {
          btn.style.backgroundColor = "#2c3e50";
          btn.style.color = "#ffffff";
          btn.style.fontWeight = "bold";
        } else {
          btn.style.backgroundColor = "#ffffff";
          btn.style.color = "#333333";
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
    cell.style.border = "1px solid #e0e0e0";
    cell.style.borderRadius = "4px";
    cell.style.padding = "4px 2px";
    cell.style.minHeight = "55px";
    cell.style.backgroundColor = "#ffffff";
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
      badge.style.fontSize = "0.65rem";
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
        btn.style.border = "1px solid #ccc";
        btn.style.cursor = "pointer";

        if (mKey === window.activeCalendarMonth) {
          btn.style.backgroundColor = "#2c3e50";
          btn.style.color = "#ffffff";
          btn.style.fontWeight = "bold";
        } else {
          btn.style.backgroundColor = "#ffffff";
          btn.style.color = "#333333";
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
    cell.style.border = "1px solid #e0e0e0";
    cell.style.borderRadius = "4px";
    cell.style.padding = "4px 2px";
    cell.style.minHeight = "55px";
    cell.style.backgroundColor = "#ffffff";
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
      badge.style.fontSize = "0.65rem";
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
        btn.style.border = "1px solid #ccc";
        btn.style.cursor = "pointer";

        if (mKey === window.activeCalendarMonth) {
          btn.style.backgroundColor = "#2c3e50";
          btn.style.color = "#ffffff";
          btn.style.fontWeight = "bold";
        } else {
          btn.style.backgroundColor = "#ffffff";
          btn.style.color = "#333333";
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
    cell.style.border = "1px solid #e0e0e0";
    cell.style.borderRadius = "4px";
    cell.style.padding = "4px 2px";
    cell.style.minHeight = "55px";
    cell.style.backgroundColor = "#ffffff";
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
      badge.style.fontSize = "0.65rem";
      badge.style.fontWeight = "600";
      badge.style.whiteSpace = "nowrap";
      badge.innerText = entry.label;
      badgeContainer.appendChild(badge);
    });

    cell.appendChild(badgeContainer);
    grid.appendChild(cell);
  }
}

export async function renderFirstFoodCalendar(startDate, endDate, records, mode = "food") {
  const isEnzymeMode = mode === "enzyme";
  const itemWord = isEnzymeMode ? "Enzyme" : "Food";
  const grid = document.getElementById("calendar-grid");
  const titleHeader = document.getElementById("calendar-title");
  const navContainer = document.getElementById("calendar-month-nav");
  if (!grid) return;
  grid.innerHTML = "";

  if (!startDate || !endDate) return;

  // Retrieve custom foods from Firestore instead of localStorage
  let customFoods = [];
  const user = currentUser || auth.currentUser;
  if (user && !isEnzymeMode) {
    try {
      const docRef = doc(db, "users", user.uid, "logs", "food_settings");
      const docSnap = await getDoc(docRef);
      if (docSnap.exists() && Array.isArray(docSnap.data().customFoods)) {
        customFoods = docSnap.data().customFoods;
      }
    } catch (err) {
      console.error("Error fetching custom foods for calendar:", err);
    }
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

    // Enzyme mode: first date each added (custom) enzyme was logged as taken
    if (isEnzymeMode) {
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

    if (Array.isArray(logData.soups) && logData.soups.length > 0) {
      logData.soups.forEach(soup => {
        if (Array.isArray(soup.ingredients)) {
          ingredientsToProcess.push(...soup.ingredients);
        }
      });
    } else if (Array.isArray(logData.foods)) {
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
        btn.style.border = "1px solid #ccc";
        btn.style.cursor = "pointer";

        if (mKey === window.activeCalendarMonth) {
          btn.style.backgroundColor = "#2c3e50";
          btn.style.color = "#ffffff";
          btn.style.fontWeight = "bold";
        } else {
          btn.style.backgroundColor = "#ffffff";
          btn.style.color = "#333333";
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
  const palette = ["#27ae60", "#2980b9", "#8e44ad", "#d35400", "#16a085", "#c0392b"];
  const allFoods = Object.keys(firstFoodDates).sort();

  allFoods.forEach((food, idx) => {
    const introDate = firstFoodDates[food];
    if (introDate && introDate.startsWith(window.activeCalendarMonth)) {
      if (!dateIntroductionsMap[introDate]) dateIntroductionsMap[introDate] = [];
      dateIntroductionsMap[introDate].push({
        name: food,
        color: palette[idx % palette.length]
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
    cell.style.border = "1px solid #e0e0e0";
    cell.style.borderRadius = "4px";
    cell.style.padding = "4px 2px";
    cell.style.minHeight = "55px";
    cell.style.backgroundColor = "#ffffff";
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
      badge.style.fontSize = "0.65rem";
      badge.style.fontWeight = "600";
      badge.style.whiteSpace = "nowrap";
      badge.style.overflow = "hidden";
      badge.style.textOverflow = "ellipsis";
      badge.style.maxWidth = "90%";
      badge.innerText = item.name;
      badge.title = `Introduced on ${fullDateKey}: ${item.name}`;
      badgeContainer.appendChild(badge);
    });

    cell.appendChild(badgeContainer);
    grid.appendChild(cell);
  }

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
      listContainer.innerHTML = `<p style="color: #7f8c8d; font-style: italic; font-size: 0.9rem; text-align: center;">No new ${isEnzymeMode ? "enzymes" : "foods"} introduced yet.</p>`;
    } else {
      const title = document.createElement("h4");
      title.innerText = `All Introduced ${itemWord}s Log`;
      title.style.marginBottom = "10px";
      title.style.color = "#2c3e50";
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
        li.style.backgroundColor = "#ffffff";
        li.style.border = "1px solid #e0e0e0";
        li.style.borderLeft = "4px solid #2980b9";
        li.style.borderRadius = "4px";
        li.style.fontSize = "0.85rem";

        const formattedDate = new Date(dateStr + "T00:00:00").toLocaleDateString(undefined, {
          month: 'short',
          day: 'numeric',
          year: 'numeric'
        });

        li.innerHTML = `<strong>${foodName}</strong> <span style="color: #7f8c8d;">${formattedDate}</span>`;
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

document.addEventListener("DOMContentLoaded", () => {
  ["formula", "water", "walk", "sleep"].forEach(type => {
    const btn = document.getElementById(`set-${type}-goal-btn`);
    if (btn) btn.addEventListener("click", () => saveGoalToFirebase(type));
  });
});

// Render cards in the UI for each recorded soup
function renderSavedSoups() {
  savedSoupsList.innerHTML = "";

  if (loggedSoups.length === 0) {
    savedSoupsList.innerHTML = `<p style="font-size: 0.95rem; color: #888; margin: 0;">No soups recorded yet.</p>`;
    return;
  }

  loggedSoups.forEach((soup, index) => {
    const card = document.createElement("div");
    card.style.cssText = "position: relative; background: #fff; border: 1px solid #ddd; border-radius: 6px; padding: 12px 75px 12px 14px; margin-bottom: 10px; width: 100%; box-sizing: border-box;";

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
        <p style="margin: 0; font-weight: bold; font-size: 1rem; color: #2c3e50; line-height: 1.2;">
          ${soup.name} <span style="font-weight: normal; color: #666; font-size: 0.9rem;">(Created at ${formattedTime})</span>
        </p>
        <p style="margin: 0; font-size: 0.9rem; color: #444; word-break: break-word; line-height: 1.4;">
          <strong>Ingredients:</strong> ${ingredientSummary}
        </p>
        <div style="display: flex; align-items: center; gap: 8px; margin-top: 4px;">
          <label style="font-size: 0.9rem; font-weight: bold; color: #444; line-height: 1; margin: 0;">Time Consumed:</label>
          <input type="time" 
                 class="soup-consumed-time" 
                 data-index="${index}" 
                 value="${currentConsumedTime}" 
                 style="padding: 4px 8px; font-size: 0.9rem; border: 1px solid #ccc; border-radius: 4px; height: 32px; box-sizing: border-box;" />
        </div>
      </div>
      <!-- Action Buttons -->
      <div style="position: absolute; top: 10px; right: 10px; display: flex; gap: 4px;">
        <button type="button" onclick="window.editSoup(${index})" title="Edit Soup" style="padding: 4px 8px; background: #3498db; color: white; border: none; border-radius: 4px; cursor: pointer; font-weight: bold; font-size: 0.8rem; display: flex; align-items: center; justify-content: center;">Edit</button>
        <button type="button" onclick="window.removeSoup(${index})" title="Delete Soup" style="width: 26px; height: 26px; background: #e74c3c; color: white; border: none; border-radius: 4px; cursor: pointer; font-weight: bold; font-size: 0.85rem; display: flex; align-items: center; justify-content: center; padding: 0;">✕</button>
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
  if (typeof soupTimeInput !== "undefined" && soupTimeInput) soupTimeInput.value = "";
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
  const createdTime = soupTimeInput?.value || document.getElementById("log-time")?.value || "";

  // Check if we are updating an existing entry
  if (editingSoupIndex !== null && loggedSoups[editingSoupIndex]) {
    loggedSoups[editingSoupIndex] = {
      ...loggedSoups[editingSoupIndex],
      name: soupName,
      time: createdTime,
      ingredients: selectedIngredients
    };
  } else {
    // Add new entry
    loggedSoups.push({
      name: soupName,
      time: createdTime,
      consumedTime: "",
      ingredients: selectedIngredients
    });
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
    container.innerHTML = `<p style="font-size: 0.85rem; color: #888; margin: 0;">No bowel movements logged yet.</p>`;
    return;
  }

  container.innerHTML = "";
  bmRows.forEach((row, index) => {
    const timeVal = row.querySelector(".bm-time")?.value || `Bowel Movement #${index + 1}`;
    
    const div = document.createElement("div");
    div.className = "bm-handwash-row";
    div.style.cssText = "display: flex; align-items: center; gap: 16px; font-size: 0.85rem;";
    div.innerHTML = `
      <span style="color: #555; min-width: 130px; line-height: 1;">${timeVal}:</span>
      <div style="display: flex; align-items: center; gap: 16px;">
        <label style="display: flex; align-items: center; gap: 6px; cursor: pointer; margin: 0; line-height: 1;">
          <input type="radio" name="handwash_bm_${index}" value="yes" style="margin: 0; vertical-align: middle;" /> Yes
        </label>
        <label style="display: flex; align-items: center; gap: 6px; cursor: pointer; margin: 0; line-height: 1;">
          <input type="radio" name="handwash_bm_${index}" value="no" style="margin: 0; vertical-align: middle;" /> No
        </label>
      </div>
      <br>
    `;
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
  const row = document.createElement("div");
  row.className = `${sectionPrefix}-row dynamic-med-row`;
  row.setAttribute("data-section", sectionPrefix);
  
  row.style.cssText = "display: grid; grid-template-columns: 2fr 1.5fr 1fr 2fr 30px; gap: 10px; align-items: center; width: 100%;";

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
    <input type="text" class="${sectionPrefix}-name med-name" placeholder="Name" value="${initialData.name || ''}" style="padding: 6px 8px; border: 1px solid #ccc; border-radius: 4px; font-size: 0.85rem; width: 100%; box-sizing: border-box; margin: 0;" />
    <input type="text" class="${sectionPrefix}-dosage med-dosage" placeholder="" value="${initialData.dosage || ''}" style="padding: 6px 8px; border: 1px solid #ccc; border-radius: 4px; font-size: 0.85rem; width: 100%; box-sizing: border-box; margin: 0;" />
    
    <div style="display: flex; justify-content: center; align-items: center;">
      <button type="button" class="${sectionPrefix}-active-toggle med-toggle" data-state="${state}" style="background: ${btnBg}; color: white; border: none; border-radius: 4px; width: 26px; height: 26px; font-weight: bold; cursor: pointer; display: flex; align-items: center; justify-content: center; font-size: 0.8rem; padding: 0; margin: 0;">
        ${btnIcon}
      </button>
    </div>

    <input type="text" class="${sectionPrefix}-notes med-notes" placeholder="Notes..." value="${initialData.notes || ''}" style="padding: 6px 8px; border: 1px solid #ccc; border-radius: 4px; font-size: 0.85rem; width: 100%; box-sizing: border-box; margin: 0;" />
    
    <button type="button" class="remove-med-btn" style="background: #e74c3c; color: white; border: none; border-radius: 4px; height: 28px; width: 30px; font-size: 0.8rem; cursor: pointer; margin: 0; display: flex; align-items: center; justify-content: center;">✕</button>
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
      btn.style.background = "#e74c3c";
      btn.textContent = "✕";
    } else if (currentState === "discontinued") {
      btn.setAttribute("data-state", "unchecked");
      btn.style.background = "#bdc3c7";
      btn.textContent = "";
    } else {
      btn.setAttribute("data-state", "checked");
      btn.style.background = "#27ae60";
      btn.textContent = "✓";
    }
  }
});


// Fetch persistent meds from user's subcollection
export async function loadUserMedications() {
  const user = currentUser || auth.currentUser;
  if (!user) return;

  const morningList = document.getElementById("morning-meds-list");
  const eveningList = document.getElementById("evening-meds-list");
  const bedtimeList = document.getElementById("bedtime-meds-list");

  if (morningList) morningList.innerHTML = "";
  if (eveningList) eveningList.innerHTML = "";
  if (bedtimeList) bedtimeList.innerHTML = "";

  try {
    const docRef = doc(db, "users", user.uid, "logs", "medication_settings");
    const docSnap = await getDoc(docRef);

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
  } catch (err) {
    console.error("Error loading persistent medication settings:", err);
  }
}

// Save current medication UI inputs to user's subcollection
export async function saveMedicationsToFirebase() {
  const user = auth.currentUser;
  if (!user) return;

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

  try {
    const medDocRef = doc(db, "users", user.uid, "logs", "medication_settings");
    await setDoc(medDocRef, {
      morningMeds: parseMasterRows("morning-med"),
      eveningMeds: parseMasterRows("evening-med"),
      bedtimeMeds: parseMasterRows("bedtime-med")
    }, { merge: true });
  } catch (err) {
    console.error("Error auto-saving medication template:", err);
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
    if (e.target.closest(".dynamic-med-row")) {
      saveMedicationsToFirebase();
    }
  });

  document.addEventListener("click", (e) => {
    if (e.target.classList.contains("remove-med-btn")) {
      const row = e.target.closest(".dynamic-med-row");
      if (row) {
        row.remove();
        saveMedicationsToFirebase();
      }
    }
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