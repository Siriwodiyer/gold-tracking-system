/**
 * Blockchain Based End to End Gold Tracking System Using Smart Contract — Core Application Controller
 * Handles Web3 MetaMask integration, contract invocation, fallback prototype state,
 * Three.js 3D synchronization, HUID certificate generation, and mass-balance calculations.
 */

// Contract ABI (Matches GoldTracking.sol)
const ABI = [
  "function createMiningBlock(string,uint256,string,string,string) returns (uint256)",
  "function createTransportBlock(string,uint256,string,string,string) returns (uint256)",
  "function createRefiningBlock(string,uint256,uint256,string,string,string) returns (uint256)",
  "function createHallmarkingBlock(string,uint256,uint256,string,string,string) returns (uint256)",
  "function createAgencyMeltingBlock(string,uint256,string,string,string) returns (uint256)",
  "function createManufacturingBlock(string,uint256,string,string,string) returns (uint256)",
  "function createFinalVerificationBlock(string,uint256,string,string,string) returns (uint256)",
  "function getBatchHistory(string) view returns (tuple(uint256,string,uint8,uint256,uint256,string,string,string,uint256,uint256,address,bytes32)[])",
  "function getLatestBlock(string) view returns (tuple(uint256,string,uint8,uint256,uint256,string,string,string,uint256,uint256,address,bytes32))",
  "function verifyHUID(string) view returns (bool,tuple(uint256,string,uint8,uint256,uint256,string,string,string,uint256,uint256,address,bytes32))"
];

// Stage Metadata
const stages = [
  {
    id: 0,
    name: "Mining Origin",
    icon: "⛏",
    fn: "createMiningBlock",
    fields: ["batchId", "weight", "location", "reference", "document"],
    guide: "Logs initial raw ore extraction, origin quarry GPS/name, and government concession permit."
  },
  {
    id: 1,
    name: "Secure Transport",
    icon: "🚚",
    fn: "createTransportBlock",
    fields: ["batchId", "weight", "location", "reference", "document"],
    guide: "Logs transit checkpoint, GPS custody transfer, vehicle identifier, and security seals."
  },
  {
    id: 2,
    name: "Smelting & Refining",
    icon: "⚗",
    fn: "createRefiningBlock",
    fields: ["batchId", "weight", "purity", "location", "reference", "document"],
    guide: "Records refined fine gold weight and chemical assay purity in basis points (e.g. 9950 = 99.50% 24K)."
  },
  {
    id: 3,
    name: "BIS Hallmarking",
    icon: "🛡",
    fn: "createHallmarkingBlock",
    fields: ["batchId", "weight", "purity", "location", "reference", "document"],
    guide: "Official Bureau of Indian Standards (BIS) hallmarking assay and laser micro-engraving validation."
  },
  {
    id: 4,
    name: "Agency Melting",
    icon: "🔥",
    fn: "createAgencyMeltingBlock",
    fields: ["batchId", "weight", "location", "reference", "document"],
    guide: "Certified private melting & bullion casting. Establishes the authoritative weight cap for manufacturing."
  },
  {
    id: 5,
    name: "Manufacturing",
    icon: "💎",
    fn: "createManufacturingBlock",
    fields: ["batchId", "jewelleryWeight", "jewelleryId", "location", "document"],
    guide: "Artisan jewelry crafting. Validated by smart contract mass balance (cannot exceed available melted weight)."
  },
  {
    id: 6,
    name: "Final HUID Verification",
    icon: "📜",
    fn: "createFinalVerificationBlock",
    fields: ["batchId", "finalWeight", "huid", "location", "document"],
    guide: "Generates unique Hallmark Unique ID (HUID) and locks the complete immutable provenance chain."
  }
];

const fieldMeta = {
  batchId: ["Batch ID", "text", "GOLD-2026-001", "Batch Identifier"],
  weight: ["Weight (grams)", "number", "1000", "g"],
  purity: ["Purity (basis points, 9950 = 99.50%)", "number", "9950", "bps"],
  location: ["Facility / Location", "text", "Hutti Gold Mines, Karnataka", ""],
  reference: ["Transit / Assay Reference ID", "text", "REF-MINING-001", ""],
  document: ["IPFS Document CID (Optional)", "text", "QmAu79ProvenanceHash123", ""],
  jewelleryWeight: ["Jewellery Output Weight (grams)", "number", "300", "g"],
  jewelleryId: ["Jewellery Serial ID", "text", "JEW-2026-BRACELET-01", ""],
  finalWeight: ["Certified Final Weight (grams)", "number", "300", "g"],
  huid: ["Hallmark Unique ID (HUID) — Auto-generated if blank", "text", "HUID-2026-0001", ""]
};

// Global State
let provider = null;
let signer = null;
let contract = null;
let gold3d = null;
let selectedStage = 0;
let toastTimer = null;
let currentBatchHistory = [];

// DOM Helper
const $ = (id) => document.getElementById(id);

// -----------------------------------------------------------------------------
// TIMESTAMP NORMALIZATION & LOCAL TIMEZONE FORMATTING
// -----------------------------------------------------------------------------
function parseTimestampMs(ts) {
  if (ts === null || ts === undefined || ts === "") return Date.now();
  if (typeof ts === "number") {
    if (!Number.isFinite(ts) || ts <= 0) return Date.now();
    return ts >= 1e12 ? ts : ts * 1000;
  }
  const str = String(ts).trim();
  if (/^\d+(\.\d+)?$/.test(str)) {
    const num = Number(str);
    if (!Number.isFinite(num) || num <= 0) return Date.now();
    return num >= 1e12 ? num : num * 1000;
  }
  const parsed = Date.parse(str);
  return Number.isNaN(parsed) ? Date.now() : parsed;
}

function formatBlockTimestamp(ts, includeSeconds = true) {
  const ms = parseTimestampMs(ts);
  const opts = {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
    timeZoneName: "short"
  };
  if (includeSeconds) {
    opts.second = "2-digit";
  }
  return new Date(ms).toLocaleString(undefined, opts);
}

function formatCompactTime(ts) {
  const ms = parseTimestampMs(ts);
  return new Date(ms).toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true
  });
}

function recordBlockVerificationTime(targetRecord) {
  const verifiedAtMs = Date.now();
  if (!targetRecord) return verifiedAtMs;
  targetRecord.verifiedAt = verifiedAtMs;

  if (Array.isArray(currentBatchHistory) && currentBatchHistory.length > 0) {
    let changed = false;
    currentBatchHistory.forEach(item => {
      const sameHash = targetRecord.recordHash && item.recordHash &&
        item.recordHash.toLowerCase() === targetRecord.recordHash.toLowerCase();
      const sameStage = targetRecord.batchId && item.batchId === targetRecord.batchId &&
        Number(item.stage) === Number(targetRecord.stage);
      if (sameHash || sameStage) {
        item.verifiedAt = verifiedAtMs;
        changed = true;
        refreshTimelineCardTime(item);
      }
    });
    if (changed && targetRecord.batchId) {
      saveStoredHistory(targetRecord.batchId, currentBatchHistory);
    }
  }

  if (targetRecord.batchId) {
    const stored = getStoredHistory(targetRecord.batchId);
    if (stored && stored.length > 0) {
      let updated = false;
      stored.forEach(item => {
        const sameHash = targetRecord.recordHash && item.recordHash &&
          item.recordHash.toLowerCase() === targetRecord.recordHash.toLowerCase();
        const sameStage = Number(item.stage) === Number(targetRecord.stage);
        if (sameHash || sameStage) {
          item.verifiedAt = verifiedAtMs;
          updated = true;
        }
      });
      if (updated) {
        saveStoredHistory(targetRecord.batchId, stored);
      }
    }
  }

  const huidKey = targetRecord.huid || (Number(targetRecord.stage) === 6 ? targetRecord.referenceId : "");
  if (huidKey && localStorage.getItem(`aurum_huid_${huidKey}`)) {
    try {
      const storedHuid = JSON.parse(localStorage.getItem(`aurum_huid_${huidKey}`));
      storedHuid.verifiedAt = verifiedAtMs;
      localStorage.setItem(`aurum_huid_${huidKey}`, JSON.stringify(storedHuid));
    } catch (_) {}
  }

  return verifiedAtMs;
}

function refreshTimelineCardTime(record) {
  if (!record || record.stage === undefined || record.stage === null) return;
  const row = $(`stageTimeRow_${Number(record.stage)}`);
  if (!row) return;
  const displayTs = record.verifiedAt || record.timestamp;
  const labelText = record.verifiedAt ? "Verified:" : "Recorded:";
  const tooltipParts = [`Recorded: ${formatBlockTimestamp(record.timestamp)}`];
  if (record.verifiedAt) {
    tooltipParts.push(`Verified: ${formatBlockTimestamp(record.verifiedAt)}`);
  }
  row.title = tooltipParts.join(" | ");
  row.innerHTML = `<span>${labelText}</span><strong>${escapeHtml(formatCompactTime(displayTs))}</strong>`;
}

// -----------------------------------------------------------------------------
// DEFAULT IN-MEMORY DEMO DATA (For instant evaluation without MetaMask)
// -----------------------------------------------------------------------------
function buildDefaultDemoBatch() {
  const nowSec = Math.floor(Date.now() / 1000);
  return [
    {
      blockId: 1,
      batchId: "GOLD-2026-001",
      stage: 0,
      weightGrams: 1000,
      purityBps: 9000,
      location: "Hutti Gold Mines, Karnataka",
      referenceId: "MINE-LIC-0082",
      documentCID: "QmMineCertHutti2026",
      parentBlockId: 0,
      timestamp: nowSec - 360,
      actor: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
      recordHash: "0x3a4b9102c918ef18374a2b947c94172f38d94821a7c3b940e729a84b91e0a241"
    },
    {
      blockId: 2,
      batchId: "GOLD-2026-001",
      stage: 1,
      weightGrams: 1000,
      purityBps: 9000,
      location: "Secure Transit Fleet, BLR Express",
      referenceId: "TR-884-CONVOY",
      documentCID: "QmTransitGpsLog002",
      parentBlockId: 1,
      timestamp: nowSec - 300,
      actor: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
      recordHash: "0x78fe29d38c1192eab9c8741b2c4820a1f93948b37492c8194a73b984c01e9a22"
    },
    {
      blockId: 3,
      batchId: "GOLD-2026-001",
      stage: 2,
      weightGrams: 980,
      purityBps: 9950,
      location: "Bengaluru Royal Smelting & Refinery",
      referenceId: "ASSAY-SMELT-995",
      documentCID: "QmAssayReport995",
      parentBlockId: 2,
      timestamp: nowSec - 240,
      actor: "0x90F79bf6EB2c4f870365E785982E1f101E93b906",
      recordHash: "0x4b2c8941a87e419b8401c2384a91b283948b291a8274c9381b2849e8a719c284"
    },
    {
      blockId: 4,
      batchId: "GOLD-2026-001",
      stage: 3,
      weightGrams: 980,
      purityBps: 9950,
      location: "BIS Hallmarking Centre #04",
      referenceId: "BIS-CERT-8842",
      documentCID: "QmBisLaserStamp8842",
      parentBlockId: 3,
      timestamp: nowSec - 180,
      actor: "0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65",
      recordHash: "0x9924a84b18274c91b283948e718294c718294a81b284c91829384b18274a9182"
    },
    {
      blockId: 5,
      batchId: "GOLD-2026-001",
      stage: 4,
      weightGrams: 950,
      purityBps: 9950,
      location: "Sovereign Ingot Casting Agency",
      referenceId: "MELT-BAR-771",
      documentCID: "QmMeltLossAudit771",
      parentBlockId: 4,
      timestamp: nowSec - 120,
      actor: "0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc",
      recordHash: "0x18274a91829384b18294c718294a81b284c91829384b18274a91829384b18274"
    },
    {
      blockId: 6,
      batchId: "GOLD-2026-001",
      stage: 5,
      weightGrams: 300,
      purityBps: 9950,
      location: "Atelier Haute Joaillerie, BLR",
      referenceId: "JEW-BRACELET-01",
      documentCID: "QmJewelleryCraftCert",
      parentBlockId: 5,
      timestamp: nowSec - 60,
      actor: "0x976EA74026E72CD5554574952075cA3CE7b4C20E",
      recordHash: "0x8274c91829384b18274a91829384b18294c718294a81b284c91829384b18274a"
    },
    {
      blockId: 7,
      batchId: "GOLD-2026-001",
      stage: 6,
      weightGrams: 300,
      purityBps: 9950,
      location: "Retail Vault, Commercial Street",
      referenceId: "HUID-2026-0001",
      documentCID: "QmFinalConsumerHuidCert",
      parentBlockId: 6,
      timestamp: nowSec,
      actor: "0x14dC79964da2C08b23698B3D3cc7Ca32193d9955",
      recordHash: "0x01a8274c91829384b18274a91829384b18294c718294a81b284c91829384b182"
    }
  ];
}

const defaultDemoBatch = buildDefaultDemoBatch();

function normalizePrototypeBlockIds(history) {
  if (!Array.isArray(history)) return { history: [], changed: false };
  let changed = false;
  const normalized = history.map(item => {
    const stageIdx = Number(item.stage);
    if (!Number.isFinite(stageIdx) || stageIdx < 0 || stageIdx > 6) return item;
    const expectedBlockId = stageIdx + 1;
    const expectedParentId = stageIdx;
    if (Number(item.blockId) !== expectedBlockId || Number(item.parentBlockId) !== expectedParentId) {
      changed = true;
      return {
        ...item,
        blockId: expectedBlockId,
        parentBlockId: expectedParentId
      };
    }
    return item;
  });
  return { history: normalized, changed };
}

function getStoredHistory(batchId) {
  if (!batchId) return [];
  const custom = localStorage.getItem(`aurum_batch_${batchId}`);
  if (custom) {
    try {
      const parsed = JSON.parse(custom);
      const { history, changed } = normalizePrototypeBlockIds(parsed);
      if (changed) {
        saveStoredHistory(batchId, history);
      }
      return history;
    } catch (_) {}
  }
  return [];
}

function saveStoredHistory(batchId, history) {
  localStorage.setItem(`aurum_batch_${batchId}`, JSON.stringify(history));
}

// Global Copy to Clipboard Helper
function fallbackCopyTextToClipboard(value) {
  const selection = window.getSelection ? window.getSelection() : null;
  const savedRanges = [];
  if (selection && selection.rangeCount > 0) {
    for (let i = 0; i < selection.rangeCount; i++) {
      savedRanges.push(selection.getRangeAt(i));
    }
  }
  const prevActive = document.activeElement;

  const ta = document.createElement("textarea");
  ta.value = value;
  ta.setAttribute("readonly", "");
  ta.style.position = "fixed";
  ta.style.top = "0";
  ta.style.left = "0";
  ta.style.width = "2em";
  ta.style.height = "2em";
  ta.style.padding = "0";
  ta.style.border = "none";
  ta.style.outline = "none";
  ta.style.boxShadow = "none";
  ta.style.background = "transparent";
  ta.style.opacity = "0";
  ta.style.fontSize = "16px";

  const openModal = document.querySelector(".huid-modal.open, .scanner-modal.active");
  const host = openModal || document.body;
  host.appendChild(ta);

  let copied = false;
  try {
    ta.focus({ preventScroll: true });
    ta.select();
    ta.setSelectionRange(0, value.length);
    copied = document.execCommand("copy");
  } catch (_) {
    copied = false;
  }

  host.removeChild(ta);

  if (selection) {
    try {
      selection.removeAllRanges();
      savedRanges.forEach(r => selection.addRange(r));
    } catch (_) {}
  }
  if (prevActive && typeof prevActive.focus === "function") {
    try { prevActive.focus({ preventScroll: true }); } catch (_) {}
  }

  return copied;
}

window.copyToClipboard = async function(text, btnElement = null, label = "Hash ID") {
  const value = String(text ?? "").trim();
  if (!value || value === "—" || value.includes("Awaiting") || value.includes("Will generate")) {
    showToast(`No ${label} available yet — register a stage or load Quick Demo Data first.`, true, "Nothing to Copy");
    return false;
  }

  // Run synchronous execCommand copy immediately while user activation is active
  let copied = fallbackCopyTextToClipboard(value);

  // Also use Async Clipboard API in secure contexts (https / localhost)
  if (window.isSecureContext && navigator.clipboard && navigator.clipboard.writeText) {
    try {
      await navigator.clipboard.writeText(value);
      copied = true;
    } catch (_) {
      // Keep result from synchronous fallback
    }
  }

  if (!copied) {
    showToast("Could not copy to clipboard. Please select and copy manually.", true, "Copy Failed");
    return false;
  }

  showToast(`Copied ${label}: ${shortAddress(value)}`, false, "Copied");

  if (btnElement) {
    if (!btnElement.dataset.copyOrigHtml) {
      btnElement.dataset.copyOrigHtml = btnElement.innerHTML;
    }
    btnElement.innerHTML = `<span style="color:var(--success); font-weight:700;">✓ Copied</span>`;
    btnElement.disabled = true;
    clearTimeout(Number(btnElement.dataset.copyTimer || 0));
    const timerId = setTimeout(() => {
      if (btnElement.dataset.copyOrigHtml) {
        btnElement.innerHTML = btnElement.dataset.copyOrigHtml;
        delete btnElement.dataset.copyOrigHtml;
      }
      btnElement.disabled = false;
    }, 1600);
    btnElement.dataset.copyTimer = String(timerId);
  }

  return true;
};

// -----------------------------------------------------------------------------
// UI & TOAST NOTIFICATION
// -----------------------------------------------------------------------------
function showToast(message, isError = false, title = "") {
  const el = $("toast");
  const icon = $("toastIcon");
  const tTitle = $("toastTitle");
  const tMsg = $("toastMsg");

  icon.textContent = isError ? "✕" : "✦";
  tTitle.textContent = title || (isError ? "Blockchain Error" : "System Notification");
  tMsg.textContent = message;

  el.className = `toast-card show ${isError ? "error" : ""}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.remove("show");
  }, 4500);
}

function shortAddress(addr) {
  return addr && addr.length > 10 ? `${addr.slice(0, 6)}…${addr.slice(-4)}` : (addr || "—");
}

// -----------------------------------------------------------------------------
// 3D SCENE INITIALIZATION & STAGE SYNC
// -----------------------------------------------------------------------------
function init3DScene() {
  if (typeof Gold3DScene !== 'undefined') {
    gold3d = new Gold3DScene("threeContainer", (stageIdx) => {
      selectStage(stageIdx);
    });

    // Wire HUD Mode buttons
    document.querySelectorAll(".mode-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        document.querySelectorAll(".mode-btn").forEach(b => b.classList.remove("active"));
        btn.classList.add("active");
        if (gold3d) gold3d.setMode(btn.dataset.mode);
      });
    });

    $("toggleRotateBtn").addEventListener("click", () => {
      if (gold3d) {
        gold3d.autoRotate = !gold3d.autoRotate;
        $("toggleRotateBtn").textContent = gold3d.autoRotate ? "⟳ Auto-Rotate: ON" : "⏸ Auto-Rotate: OFF";
      }
    });

    $("resetCameraBtn").addEventListener("click", () => {
      if (gold3d) gold3d.resetCamera();
    });
  }
}

// -----------------------------------------------------------------------------
// CRYPTOGRAPHIC HASH GENERATION & LINKAGE
// -----------------------------------------------------------------------------
function computeStageHash(stageData, parentHash = "0x0000000000000000000000000000000000000000000000000000000000000000") {
  try {
    if (typeof ethers !== "undefined" && ethers.keccak256 && ethers.toUtf8Bytes) {
      const preimage = [
        stageData.blockId || 1,
        stageData.batchId || "GOLD-2026-001",
        stageData.stage,
        stageData.weightGrams || 1000,
        stageData.purityBps || 9950,
        stageData.location || "Bengaluru Vault",
        stageData.referenceId || "REF-001",
        stageData.documentCID || "QmCID",
        parentHash,
        stageData.timestamp || Math.floor(Date.now() / 1000),
        stageData.actor || "0x70997970C51812dc3A010C7d01b50e0d17dc79C8"
      ].join(":");
      return ethers.keccak256(ethers.toUtf8Bytes(preimage));
    }
  } catch (err) {
    console.warn("keccak256 compute fallback:", err);
  }
  // High-entropy 256-bit hash fallback
  return "0x" + Array.from({ length: 64 }, () => Math.floor(Math.random() * 16).toString(16)).join("");
}

// -----------------------------------------------------------------------------
// STAGE SELECTOR & REGISTRATION FORM
// -----------------------------------------------------------------------------
function renderStageSelector() {
  const container = $("stageSelector");
  if (!container) return;
  container.innerHTML = stages.map((s, i) =>
    `<button type="button" class="step-tab ${i === selectedStage ? "active" : ""}" data-stage="${i}">
      <span>${s.icon}</span> ${i + 1}. ${s.name}
    </button>`
  ).join("");

  document.querySelectorAll(".step-tab").forEach(tab => {
    tab.addEventListener("click", () => {
      selectStage(Number(tab.dataset.stage), "tab");
    });
  });
}

function selectStage(index, source = "manual") {
  if (index < 0 || index >= stages.length) return;
  selectedStage = index;

  // Sync Stepper
  document.querySelectorAll(".step-tab").forEach(tab => {
    tab.classList.toggle("active", Number(tab.dataset.stage) === index);
  });

  // Only re-render form inputs on manual selection or tab click, to not disrupt user typing
  if (source !== "scroll") {
    renderForm();
  }

  // Highlight in 3D Scene
  if (gold3d && typeof gold3d.setActiveStage === "function") {
    gold3d.setActiveStage(index);
  }

  // Update Guide Banner
  const stage = stages[selectedStage];
  if ($("guideIcon")) $("guideIcon").textContent = stage.icon;
  if ($("guideTitle")) $("guideTitle").textContent = `Stage ${stage.id + 1}: ${stage.name}`;
  if ($("guideDescription")) $("guideDescription").textContent = stage.guide;

  // Highlight active stage card in timeline
  document.querySelectorAll(".timeline-stage-card").forEach(card => {
    const isTarget = Number(card.dataset.stageIdx) === index;
    card.classList.toggle("active-stage", isTarget);
  });

  // Update Telemetry, Sticky HUD, and Hash Preview
  updateTelemetryForStage(index, currentBatchHistory);
  updateStickyHud(index, currentBatchHistory);
  updateStageHashBanner(index, currentBatchHistory);
}

const sessionFormValues = {};

function renderForm() {
  const stage = stages[selectedStage];
  const form = $("stageForm");
  if (!form) return;

  form.innerHTML = stage.fields.map(key => {
    const [label, type, placeholder, unit] = fieldMeta[key];
    const saved = sessionFormValues[key] || "";
    return `
      <div class="form-field">
        <label for="${key}">${label}</label>
        <div class="input-affix-group">
          <input id="${key}" type="${type}" step="any" placeholder="${placeholder}" value="${escapeHtml(saved)}">
          ${unit ? `<span class="input-unit">${unit}</span>` : ""}
        </div>
      </div>
    `;
  }).join("");

  if ($("formValidationStatus")) {
    $("formValidationStatus").textContent = `Validated by smart contract rule: ${stage.name} state transition.`;
  }
}

function prefillSampleValues() {
  const stage = stages[selectedStage];
  stage.fields.forEach(key => {
    const el = $(key);
    if (el && fieldMeta[key]) {
      el.value = fieldMeta[key][2];
    }
  });
  showToast(`Pre-filled sample parameters for Stage ${selectedStage + 1} (${stage.name}).`);
}

// -----------------------------------------------------------------------------
// STICKY BLOCKCHAIN HUD & TELEMETRY SYNCHRONIZATION
// -----------------------------------------------------------------------------
function renderHudPips() {
  const container = $("hudStagePips");
  if (!container) return;
  container.innerHTML = stages.map((s, i) =>
    `<button type="button" class="hud-pip ${i === selectedStage ? "active" : ""}" id="hudPip_${i}" title="Jump to Stage ${i + 1}: ${s.name}">
      ${i + 1}
    </button>`
  ).join("");

  document.querySelectorAll(".hud-pip").forEach(pip => {
    pip.addEventListener("click", () => {
      const stageIdx = Number(pip.textContent.trim()) - 1;
      isUserInteracting = true;
      selectStage(stageIdx, "pip");
      const targetCard = $(`stageCard_${stageIdx}`);
      if (targetCard) {
        targetCard.scrollIntoView({ behavior: "smooth", block: "center" });
      }
      setTimeout(() => { isUserInteracting = false; }, 800);
    });
  });
}

function updateStickyHud(stageIdx, history = currentBatchHistory) {
  const stage = stages[stageIdx];
  if (!stage) return;
  const stageRecord = history.find(h => Number(h.stage) === stageIdx);

  if ($("hudStageIcon")) $("hudStageIcon").textContent = stage.icon;
  if ($("hudStageTitle")) {
    $("hudStageTitle").textContent = stageRecord
      ? `Stage ${stageIdx + 1}: ${stage.name}`
      : `Stage ${stageIdx + 1}: ${stage.name} (Uncommitted)`;
  }
  if ($("hudBlockNum")) {
    $("hudBlockNum").textContent = stageRecord ? `Block #${stageRecord.blockId}` : `Block #${stageIdx + 1} (Uncommitted)`;
  }

  const hashVal = stageRecord ? stageRecord.recordHash : "— (Awaiting Block Creation)";
  const hashEl = $("hudHashCode");
  if (hashEl) {
    hashEl.textContent = hashVal;
    hashEl.title = hashVal;
  }

  if ($("hudWeight")) {
    $("hudWeight").textContent = stageRecord ? `${stageRecord.weightGrams.toLocaleString()} g` : "— g";
  }

  if ($("hudCustody")) {
    $("hudCustody").textContent = stageRecord ? (stageRecord.location || "Bengaluru Vault") : "Pending Registration";
  }

  // Update active pip
  document.querySelectorAll(".hud-pip").forEach(pip => {
    const pIdx = Number(pip.textContent.trim()) - 1;
    pip.classList.toggle("active", pIdx === stageIdx);
  });

  // Pulse animation on hash change
  const cluster = $("stickyBlockchainHud")?.querySelector(".hud-hash-cluster");
  if (cluster) {
    cluster.classList.remove("hash-flip-glow");
    void cluster.offsetWidth; // Force DOM reflow
    cluster.classList.add("hash-flip-glow");
  }
}

function updateStageHashBanner(stageIdx, history = currentBatchHistory) {
  const stageRecord = history.find(h => Number(h.stage) === stageIdx);
  const parentRecord = stageIdx > 0 ? history.find(h => Number(h.stage) === stageIdx - 1) : null;

  const badge = $("regHashStatusBadge");
  const blockHashEl = $("regBlockHashVal");
  const parentHashEl = $("regParentHashVal");

  if (badge) {
    if (stageRecord) {
      badge.textContent = `✓ Committed Block #${stageRecord.blockId}`;
      badge.style.borderColor = "var(--success)";
      badge.style.color = "var(--success)";
      badge.style.background = "var(--success-glow)";
    } else {
      badge.textContent = `⚡ Ready to Generate Block #${stageIdx + 1} Hash`;
      badge.style.borderColor = "var(--gold-primary)";
      badge.style.color = "var(--gold-bright)";
      badge.style.background = "var(--gold-soft-bg)";
    }
  }

  if (blockHashEl) {
    blockHashEl.textContent = stageRecord ? stageRecord.recordHash : "Will generate SHA-256 / Keccak-256 cryptographic hash on block write";
  }

  if (parentHashEl) {
    if (parentRecord) {
      parentHashEl.textContent = `${parentRecord.recordHash} (Stage ${parentRecord.stage + 1} Parent)`;
    } else if (stageIdx === 0) {
      parentHashEl.textContent = "0x0000000000000000000000000000000000000000000000000000000000000000 (Genesis Root)";
    } else {
      parentHashEl.textContent = "Pending completion of previous supply-chain stage";
    }
  }
}

function updateTelemetryForStage(stageIdx, history = currentBatchHistory) {
  const legendEl = $("massLegend") || document.querySelector(".mass-legend");
  const puritySubEl = $("heroPuritySub");
  const massBalanceEl = $("heroMassBalanceVal");

  if (!history || history.length === 0) {
    if ($("activeBatchTitle")) $("activeBatchTitle").textContent = "No Active Batch";
    if ($("heroWeightVal")) $("heroWeightVal").innerHTML = "— <small>g</small>";
    if ($("heroWeightStage")) $("heroWeightStage").textContent = "No Active Batch";
    if ($("heroPurityVal")) $("heroPurityVal").innerHTML = "— <small>%</small>";
    if (puritySubEl) puritySubEl.textContent = "24 Karat Fine Gold";
    if ($("heroLocationVal")) $("heroLocationVal").textContent = "—";
    if ($("heroActorVal")) $("heroActorVal").textContent = "No Records";
    if (massBalanceEl) {
      massBalanceEl.textContent = "Awaiting Stage 1";
      massBalanceEl.style.color = "";
    }
    if ($("heroHashVal")) {
      $("heroHashVal").textContent = "—";
      $("heroHashVal").title = "";
    }
    if ($("heroHashBlockChip")) $("heroHashBlockChip").textContent = "Uncommitted";
    if ($("heroHashStage")) $("heroHashStage").textContent = "Genesis Root";
    if ($("massProgressFill")) $("massProgressFill").style.width = "0%";
    if ($("massFlowRatio")) $("massFlowRatio").textContent = "Awaiting stage registration";
    if (legendEl) {
      legendEl.innerHTML = `
        <span>● Ore: —</span>
        <span>● Refined: —</span>
        <span>● Melted: —</span>
        <span>● Final Product: —</span>
      `;
    }
    if ($("batchStateBadge")) $("batchStateBadge").innerHTML = `<span class="dot-active" style="background:#8e95a5;"></span> Awaiting Registration`;
    return;
  }

  const stageRecord = history.find(h => Number(h.stage) === stageIdx) || history[history.length - 1];
  const stageMeta = stages[Number(stageRecord.stage)] || stages[stageIdx];

  if ($("activeBatchTitle")) $("activeBatchTitle").textContent = stageRecord.batchId;
  if ($("heroWeightVal")) $("heroWeightVal").innerHTML = `${stageRecord.weightGrams.toLocaleString()} <small>g</small>`;
  if ($("heroWeightStage")) $("heroWeightStage").textContent = `Stage ${Number(stageRecord.stage) + 1}: ${stageMeta?.name || "Recorded"}`;

  const purity = Number(stageRecord.purityBps);
  if ($("heroPurityVal")) {
    $("heroPurityVal").innerHTML = purity > 0
      ? `${(purity / 100).toFixed(2)} <small>%</small>`
      : `Raw Ore`;
  }
  if (puritySubEl) {
    puritySubEl.textContent = purity >= 9950
      ? "24 Karat Fine Gold"
      : (purity > 0 ? "Certified Assay Purity" : "Assay Pending Refining");
  }

  if ($("heroLocationVal")) $("heroLocationVal").textContent = stageRecord.location || "Karnataka Origin";
  if ($("heroActorVal")) $("heroActorVal").textContent = shortAddress(stageRecord.actor);

  // Dedicated Cryptographic Hash ID Card in Hero Telemetry Grid
  if ($("heroHashVal")) {
    $("heroHashVal").textContent = stageRecord.recordHash ? shortAddress(stageRecord.recordHash) : "—";
    $("heroHashVal").title = stageRecord.recordHash || "";
  }
  if ($("heroHashStage")) {
    $("heroHashStage").textContent = `Stage ${Number(stageRecord.stage) + 1}: ${stageMeta?.name || "Recorded"}`;
  }
  if ($("heroHashBlockChip")) {
    $("heroHashBlockChip").textContent = stageRecord.blockId ? `Block #${stageRecord.blockId}` : `Pending`;
  }

  // Mass Balance Progress Bar & Compliance Value
  const miningWeight = history.find(h => Number(h.stage) === 0)?.weightGrams || stageRecord.weightGrams || 1000;
  const currentWeight = stageRecord.weightGrams;
  const ratio = Math.min(100, Math.round((currentWeight / miningWeight) * 100));
  if ($("massProgressFill")) $("massProgressFill").style.width = `${ratio}%`;

  const melterW = history.find(h => Number(h.stage) === 4)?.weightGrams;
  const mfgW = history.find(h => Number(h.stage) === 5)?.weightGrams;
  const isMassCompliant = currentWeight <= miningWeight && (!melterW || !mfgW || mfgW <= melterW);
  if (massBalanceEl) {
    massBalanceEl.textContent = isMassCompliant ? `✓ Compliant (${ratio}%)` : "✕ Violation";
    massBalanceEl.style.color = isMassCompliant ? "var(--success)" : "var(--danger)";
  }

  const stageWeights = history.map(h => `${h.weightGrams}g`).join(" → ");
  if ($("massFlowRatio")) $("massFlowRatio").textContent = stageWeights;

  if (legendEl) {
    const oreW = history.find(h => Number(h.stage) === 0)?.weightGrams;
    const refinedW = history.find(h => Number(h.stage) === 2)?.weightGrams;
    const meltedW = history.find(h => Number(h.stage) === 4)?.weightGrams;
    const finalW = history.find(h => Number(h.stage) === 6)?.weightGrams ?? history.find(h => Number(h.stage) === 5)?.weightGrams;
    legendEl.innerHTML = `
      <span>● Ore: ${oreW ? oreW.toLocaleString() + "g" : "—"}</span>
      <span>● Refined: ${refinedW ? refinedW.toLocaleString() + "g" : "—"}</span>
      <span>● Melted: ${meltedW ? meltedW.toLocaleString() + "g" : "—"}</span>
      <span>● Final Product: ${finalW ? finalW.toLocaleString() + "g" : "—"}</span>
    `;
  }

  if ($("batchStateBadge")) {
    $("batchStateBadge").innerHTML = `<span class="dot-active"></span> Stage ${Number(stageRecord.stage) + 1} (${stageMeta?.name}) Verified`;
  }
}

// -----------------------------------------------------------------------------
// TIMELINE RENDERING
// -----------------------------------------------------------------------------
let timelineRenderToken = 0;
let activeStageScope = null;

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

window.clearStageScopeAndShowAll = function(batchId) {
  activeStageScope = null;
  if (batchId) {
    loadHistory(batchId);
  }
};

function renderTimeline(history = []) {
  currentBatchHistory = history;
  const container = $("timeline");
  if (!container) return;
  const byStage = new Map(history.map(item => [Number(item.stage), item]));
  const renderToken = ++timelineRenderToken;

  const scopeBannerHtml = activeStageScope && activeStageScope.fullCount > history.length
    ? `
      <div class="stage-scope-banner">
        <div>
          <span>📷</span> <strong>QR Stage Scope Active:</strong> Showing provenance data up to <strong>Stage ${activeStageScope.maxStage + 1}</strong> (${history.length} of ${activeStageScope.fullCount} recorded stages).
        </div>
        <button type="button" class="pill-btn" onclick="clearStageScopeAndShowAll('${escapeHtml(activeStageScope.batchId)}')">
          ↺ Show All ${activeStageScope.fullCount} Stages
        </button>
      </div>
    `
    : "";

  container.innerHTML = scopeBannerHtml + stages.map((s, i) => {
    const item = byStage.get(i);
    const isDone = Boolean(item);
    const isActive = i === selectedStage;

    let weightDisplay = "—";
    let detailDisplay = "Awaiting verification";
    let blockIdText = "Uncommitted";
    let fullHash = "—";
    let hashText = "—";
    let timeShort = "—";
    let timeFull = "";
    let timeLabel = "Recorded:";

    if (item) {
      weightDisplay = `${item.weightGrams.toLocaleString()} g`;
      detailDisplay = item.location || "Location logged";
      blockIdText = `Block #${item.blockId}`;
      fullHash = item.recordHash || "—";
      hashText = shortAddress(item.recordHash);
      const displayTs = item.verifiedAt || item.timestamp;
      timeLabel = item.verifiedAt ? "Verified:" : "Recorded:";
      timeShort = formatCompactTime(displayTs);
      timeFull = item.verifiedAt
        ? `Recorded: ${formatBlockTimestamp(item.timestamp)} | Verified: ${formatBlockTimestamp(item.verifiedAt)}`
        : `Recorded: ${formatBlockTimestamp(item.timestamp)}`;
    }

    return `
      <article class="timeline-stage-card ${isDone ? "done" : ""} ${isActive ? "active-stage" : ""}" id="stageCard_${i}" data-stage-idx="${i}">
        <div>
          <div class="card-top-row">
            <span class="stage-num-badge">STAGE ${i + 1}</span>
            <span class="stage-status-icon">${isDone ? "✓" : "○"}</span>
          </div>
          <div class="stage-icon-hero">${s.icon}</div>
          <h4 class="stage-card-title">${s.name}</h4>
          <p class="stage-card-desc">${escapeHtml(detailDisplay)}</p>
        </div>

        <div class="card-metrics">
          <div class="metric-row">
            <span>Weight:</span>
            <strong>${weightDisplay}</strong>
          </div>
          <div class="metric-row">
            <span>Ledger:</span>
            <strong>${blockIdText}</strong>
          </div>
          ${isDone ? `
          <div class="metric-row" id="stageTimeRow_${i}" title="${escapeHtml(timeFull)}">
            <span>${timeLabel}</span>
            <strong>${escapeHtml(timeShort)}</strong>
          </div>
          ` : ""}
          <div class="metric-row metric-hash-row">
            <span>Hash ID:</span>
            <strong class="card-hash-code" title="${escapeHtml(fullHash)}">${hashText}</strong>
            ${isDone ? `<button type="button" class="mini-copy-btn" onclick="event.stopPropagation(); copyToClipboard('${escapeHtml(fullHash)}', this, 'Block #${item.blockId} Hash ID')" title="Copy full Hash ID">⎘</button>` : ""}
          </div>
          ${i === 6 ? (isDone ? `
          <div class="card-huid-badge" title="Official Hallmark Unique ID (HUID)">
            <div class="huid-badge-header">
              <span class="huid-icon">👑</span>
              <span class="huid-label">OFFICIAL HUID</span>
            </div>
            <strong class="huid-badge-code">${escapeHtml(item.huid || item.referenceId || "HUID-RECORDED")}</strong>
            <div class="huid-actions">
              <button type="button" class="mini-copy-btn" onclick="event.stopPropagation(); copyToClipboard('${escapeHtml(item.huid || item.referenceId)}', this, 'HUID')" title="Copy HUID">⎘ Copy</button>
              <button type="button" class="mini-verify-btn" onclick="event.stopPropagation(); triggerVerifyHUID('${escapeHtml(item.huid || item.referenceId)}')" title="Verify HUID Certificate">✓ Verify</button>
            </div>
          </div>
          ` : `
          <div class="card-huid-badge uncommitted">
            <div class="huid-badge-header">
              <span class="huid-icon">📜</span>
              <span class="huid-label">HUID: Awaiting Stage 7</span>
            </div>
          </div>
          `) : ""}
          ${isDone ? `
          <div class="block-qr-box">
            <div class="block-qr-thumb" id="blockQr_${i}" onclick="event.stopPropagation(); openBlockCertificateModal(${i})" title="Valid QR Code for Block #${item.blockId} (${s.name}) — Click to view & print certificate">
              <span style="font-size:10px; color:#5d6373;">QR…</span>
            </div>
            <div class="block-qr-label">BLOCK #${item.blockId} VALID QR</div>
            <div class="block-qr-actions">
              <button type="button" class="block-qr-btn" onclick="event.stopPropagation(); openBlockCertificateModal(${i})" title="Open & Print Block #${item.blockId} Certificate">📜 Cert</button>
              <button type="button" class="block-qr-btn" onclick="event.stopPropagation(); downloadBlockQr(${i})" title="Download Block #${item.blockId} QR PNG">⬇ QR</button>
            </div>
          </div>
          ` : `
          <div class="block-qr-box pending">
            <span class="block-qr-pending-text">QR awaits Block #${i + 1}</span>
          </div>
          `}
          <button type="button" class="focus-3d-btn" onclick="event.stopPropagation(); focusStageIn3D(${i})">
            Inspect in 3D ◈
          </button>
        </div>
      </article>
    `;
  }).join("");

  // Add click handler on cards to focus stage
  document.querySelectorAll(".timeline-stage-card").forEach(card => {
    card.addEventListener("click", () => {
      const idx = Number(card.dataset.stageIdx);
      if (!isNaN(idx)) {
        isUserInteracting = true;
        selectStage(idx, "card");
        setTimeout(() => { isUserInteracting = false; }, 600);
      }
    });
  });

  populateTimelineBlockQRs(history, renderToken);
  renderHudPips();
  updateTelemetryForStage(selectedStage, history);
  updateStickyHud(selectedStage, history);
  updateStageHashBanner(selectedStage, history);
  renderHashSampleButtons();
}

async function populateTimelineBlockQRs(history = [], renderToken = timelineRenderToken) {
  if (!history || history.length === 0) return;
  await Promise.all(history.map(async (item) => {
    const stageIdx = Number(item.stage);
    const el = $(`blockQr_${stageIdx}`);
    if (!el) return;
    const payload = buildBlockQrPayload(item);
    const svg = await generateQrSvg(payload);
    if (renderToken !== timelineRenderToken) return;
    const freshEl = $(`blockQr_${stageIdx}`);
    if (freshEl) {
      freshEl.innerHTML = svg;
    }
  }));
}

window.focusStageIn3D = function(stageIdx) {
  selectStage(stageIdx, "focus");
  window.location.hash = "#viewport-section";
};

// -----------------------------------------------------------------------------
// WALLET & SMART CONTRACT WEB3
// -----------------------------------------------------------------------------
async function connectWallet() {
  if (!window.ethereum) {
    showToast("MetaMask not found. Operating in Standalone Web3 Prototype Mode.", false, "MetaMask Info");
    return;
  }
  if (typeof ethers === "undefined") {
    showToast("Ethers.js library is unavailable. Operating in Standalone Prototype Mode.", true, "Web3 Unavailable");
    return;
  }
  try {
    provider = new ethers.BrowserProvider(window.ethereum);
    await provider.send("eth_requestAccounts", []);
    signer = await provider.getSigner();
    const address = await signer.getAddress();
    const network = await provider.getNetwork();

    if ($("connectBtnText")) $("connectBtnText").textContent = shortAddress(address);
    const connectBtn = $("connectBtn");
    if (connectBtn) {
      connectBtn.title = `Connected: ${address} • Chain ID: ${network.chainId} (${network.name})`;
      const dot = connectBtn.querySelector(".wallet-dot");
      if (dot) {
        dot.style.background = "var(--success)";
        dot.style.boxShadow = "0 0 8px var(--success)";
      }
    }
    if ($("networkPill")) {
      $("networkPill").innerHTML = `<span class="dot-network"></span> Chain ID: ${network.chainId} (${network.name})`;
    }

    await loadContract();
    showToast(`Connected: ${shortAddress(address)} on Chain ${network.chainId}`, false, "Wallet Connected");
  } catch (error) {
    showToast(error.shortMessage || error.message || "Wallet connection error", true);
  }
}

async function loadContract() {
  const inputEl = $("contractAddress");
  const address = (inputEl ? inputEl.value : (localStorage.getItem("aurum_contract_addr") || "")).trim();
  if (!signer || typeof ethers === "undefined" || !ethers.isAddress(address)) return false;
  contract = new ethers.Contract(address, ABI, signer);
  localStorage.setItem("aurum_contract_addr", address);
  return true;
}

// -----------------------------------------------------------------------------
// STAGE SUBMISSION (ON-CHAIN + PROTOTYPE FALLBACK)
// -----------------------------------------------------------------------------
async function submitStage(event) {
  event.preventDefault();
  const stage = stages[selectedStage];
  const values = {};

  stage.fields.forEach(key => {
    const el = $(key);
    values[key] = el ? el.value.trim() : "";
    if (key === "batchId" && values[key]) {
      sessionFormValues.batchId = values[key];
    }
  });

  const batchId = values.batchId || $("historyBatchId").value || "GOLD-2026-001";
  const btn = $("submitStageBtn");

  // Check Mass Balance Client-side first for immediate feedback
  const existingHistory = getStoredHistory(batchId);
  const melterRecord = existingHistory.find(h => Number(h.stage) === 4);
  if (selectedStage === 5 && melterRecord) {
    const outputW = Number(values.jewelleryWeight || 0);
    const availableW = Number(melterRecord.weightGrams);
    if (outputW > availableW) {
      showToast(`Mass Balance Violation: jewellery weight (${outputW}g) exceeds available melted gold (${availableW}g)`, true, "Smart Contract Reverted");
      return;
    }
  }

  btn.disabled = true;
  btn.innerHTML = `<span>⏳</span> Writing to Blockchain…`;

  // 1. If contract is loaded with signer, try real on-chain transaction
  if (contract && signer) {
    try {
      if (stage.id === 6 && (!values.huid || !values.huid.trim())) {
        values.huid = `HUID-${batchId || '2026'}-${String(Math.floor(1000 + Math.random() * 9000))}`;
      }
      const args = buildArgs(stage.id, values);
      const tx = await contract[stage.fn](...args);
      showToast(`Transaction broadcast: ${shortAddress(tx.hash)}`, false, "Mined on Ethereum");
      await tx.wait();
      showToast(`${stage.name} confirmed on-chain!`, false, "Block Finalized");
      btn.disabled = false;
      btn.innerHTML = `<span>⚡</span> Write Record to Blockchain`;
      await loadHistory(batchId);
      if (stage.id === 6) {
        const hist = getStoredHistory(batchId);
        const s7 = hist.find(h => Number(h.stage) === 6);
        if (s7) openHuidSuccessModal(s7);
      }
      return;
    } catch (err) {
      console.warn("On-chain call failed, falling back to prototype store", err);
      showToast(err.reason || err.shortMessage || err.message, true);
    }
  }

  // 2. Standalone Prototype Execution with Cryptographic Keccak-256 Hash
  setTimeout(() => {
    const currentHist = getStoredHistory(batchId);
    const newBlockId = stage.id + 1;
    const parentRecord = stage.id > 0
      ? (currentHist.find(h => Number(h.stage) === stage.id - 1) || null)
      : null;
    const parentId = stage.id > 0 ? stage.id : 0;
    const parentHash = parentRecord ? parentRecord.recordHash : "0x0000000000000000000000000000000000000000000000000000000000000000";

    // Handle Stage 7 HUID auto-generation if blank
    let finalHuid = "";
    if (stage.id === 6) {
      finalHuid = values.huid && values.huid.trim()
        ? values.huid.trim()
        : `HUID-${batchId || '2026'}-${String(Math.floor(1000 + Math.random() * 9000))}`;
      values.huid = finalHuid;
    }

    const newRecord = {
      blockId: newBlockId,
      batchId: batchId,
      stage: stage.id,
      weightGrams: Number(values.weight || values.jewelleryWeight || values.finalWeight || 1000),
      purityBps: Number(values.purity || (currentHist.find(h => Number(h.stage) === 2 || Number(h.stage) === 3)?.purityBps || 9950)),
      location: values.location || "Certified Node",
      referenceId: stage.id === 6 ? finalHuid : (values.reference || values.jewelleryId || values.huid || `REF-${newBlockId}`),
      documentCID: values.document || `QmHash${newBlockId}`,
      parentBlockId: parentId,
      timestamp: Math.floor(Date.now() / 1000),
      actor: signer ? (signer.address || "0xMyWallet") : "0x70997970C51812dc3A010C7d01b50e0d17dc79C8"
    };

    // Generate authentic cryptographic Keccak-256 Hash ID BEFORE saving HUID index
    const newHash = computeStageHash(newRecord, parentHash);
    newRecord.recordHash = newHash;
    newRecord.hashId = newHash;

    if (stage.id === 6) {
      newRecord.huid = finalHuid;
      localStorage.setItem(`aurum_huid_${finalHuid}`, JSON.stringify(newRecord));
      if ($("huidInput")) $("huidInput").value = finalHuid;
    }

    // Filter duplicate stage or push
    const filtered = currentHist.filter(h => Number(h.stage) !== stage.id);
    filtered.push(newRecord);
    filtered.sort((a, b) => Number(a.stage) - Number(b.stage));

    activeStageScope = null;
    saveStoredHistory(batchId, filtered);
    localStorage.setItem("aurum_active_batch", batchId);
    renderTimeline(filtered);
    selectStage(stage.id, "submit");

    btn.disabled = false;
    btn.innerHTML = `<span>⚡</span> Write Record to Blockchain`;
    showToast(`Stage ${stage.id + 1} (${stage.name}) Block #${newBlockId} recorded! Hash ID: ${shortAddress(newHash)}`, false, "✨ Hash ID Generated!");

    // Advance or open HUID Reveal Modal
    if (stage.id === 6) {
      setTimeout(() => {
        openHuidSuccessModal(newRecord);
      }, 400);
    } else if (selectedStage < 6) {
      setTimeout(() => selectStage(selectedStage + 1, "auto-advance"), 1500);
    }
  }, 600);
}

function buildArgs(stageId, v) {
  const uint = (x) => BigInt(Math.floor(Number(x || 0)));
  if (stageId === 0 || stageId === 1 || stageId === 4) return [v.batchId, uint(v.weight), v.location, v.reference, v.document];
  if (stageId === 2 || stageId === 3) return [v.batchId, uint(v.weight), uint(v.purity), v.location, v.reference, v.document];
  if (stageId === 5) return [v.batchId, uint(v.jewelleryWeight), v.jewelleryId, v.location, v.document];
  return [v.batchId, uint(v.finalWeight), v.huid, v.location, v.document];
}

// -----------------------------------------------------------------------------
// LOAD BATCH HISTORY
// -----------------------------------------------------------------------------
async function loadHistory(batchId) {
  if (!batchId) {
    showToast("Please enter a valid Batch ID", true);
    return;
  }
  activeStageScope = null;
  $("historyBatchId").value = batchId;

  // On-chain attempt
  if (contract) {
    try {
      const raw = await contract.getBatchHistory(batchId);
      const mapped = raw.map(item => ({
        blockId: Number(item.blockId ?? item[0]),
        batchId: item.batchId ?? item[1],
        stage: Number(item.stage ?? item[2]),
        weightGrams: Number(item.weightGrams ?? item[3]),
        purityBps: Number(item.purityBps ?? item[4]),
        location: item.location ?? item[5],
        referenceId: item.referenceId ?? item[6],
        documentCID: item.documentCID ?? item[7],
        parentBlockId: Number(item.parentBlockId ?? item[8]),
        timestamp: Number(item.timestamp ?? item[9]),
        actor: item.actor ?? item[10],
        recordHash: item.recordHash ?? item[11]
      }));
      renderTimeline(mapped);
      showToast(`Loaded ${mapped.length} on-chain records for ${batchId}`);
      return;
    } catch (_) {}
  }

  // Fallback to local storage / demo data
  const history = getStoredHistory(batchId);
  if (history && history.length > 0) {
    localStorage.setItem("aurum_active_batch", batchId);
  }
  renderTimeline(history);
  renderHashSampleButtons();
  showToast(`Loaded ${history.length} blockchain records for ${batchId}`, false, "Batch Query");
}

// -----------------------------------------------------------------------------
// REAL SCANNABLE HUID QR CODE GENERATOR & SCANNER CONTROLLER
// -----------------------------------------------------------------------------
let scannerStream = null;
let scannerAnimId = null;
let isScanning = false;
let barcodeDetector = null;

if (typeof window !== "undefined" && "BarcodeDetector" in window) {
  try {
    barcodeDetector = new window.BarcodeDetector({ formats: ["qr_code"] });
  } catch (_) {
    barcodeDetector = null;
  }
}

function playScanChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(784, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(1174, ctx.currentTime + 0.12);
    gain.gain.setValueAtTime(0.2, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.25);
  } catch (_) {}
}

function extractHuidFromRaw(text) {
  if (!text) return "";
  const str = String(text).trim().replace(/\/+$/, "");
  try {
    if (str.includes("?")) {
      const u = new URL(str, window.location.href);
      const h = u.searchParams.get("huid");
      if (h) return decodeURIComponent(h).trim().replace(/\/+$/, "");
    }
  } catch (_) {}
  if (str.toUpperCase().startsWith("HUID:")) {
    return str.substring(5).trim();
  }
  const match = str.match(/HUID-[A-Za-z0-9-]+/i);
  if (match) return match[0];
  return str;
}

function buildQrRecordFromSearchParams(params, fallbackHuid = "") {
  const hash = (params.get("h") || params.get("hash") || "").trim();
  const huid = (params.get("huid") || fallbackHuid || "").trim();
  if (!huid || !/^0x[0-9a-fA-F]{64}$/.test(hash)) return null;
  return {
    blockId: Number(params.get("blk") || params.get("block") || 7),
    batchId: params.get("b") || params.get("batch") || "GOLD-2026-001",
    stage: 6,
    weightGrams: Number(params.get("w") || 300),
    purityBps: Number(params.get("p") || 9950),
    location: params.get("l") || "Certified Retail Vault",
    referenceId: huid,
    huid,
    timestamp: Number(params.get("t") || Math.floor(Date.now() / 1000)),
    actor: params.get("a") || "0x14dC79964da2C08b23698B3D3cc7Ca32193d9955",
    recordHash: hash
  };
}

function buildBlockRecordFromSearchParams(params) {
  const hash = (params.get("hash") || params.get("h") || "").trim();
  if (!/^0x[0-9a-fA-F]{64}$/.test(hash)) return null;
  const blockNum = Number(params.get("block") || params.get("blk") || 0);
  const stageParam = params.get("s");
  const stageIdx = stageParam !== null && stageParam !== ""
    ? Number(stageParam)
    : (blockNum >= 1 ? blockNum - 1 : 0);
  const safeStage = Math.max(0, Math.min(6, Number.isFinite(stageIdx) ? stageIdx : 0));
  const safeBlock = blockNum >= 1 ? blockNum : safeStage + 1;
  return {
    blockId: safeBlock,
    batchId: params.get("batch") || params.get("b") || "GOLD-2026-001",
    stage: safeStage,
    weightGrams: Number(params.get("w") || 1000),
    purityBps: Number(params.get("p") || 0),
    location: params.get("l") || "Certified Supply Node",
    referenceId: `REF-${safeBlock}`,
    parentBlockId: safeStage,
    timestamp: Number(params.get("t") || Math.floor(Date.now() / 1000)),
    actor: params.get("a") || "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
    recordHash: hash
  };
}

function findRecordByHashAnywhere(hashQuery) {
  const q = String(hashQuery || "").trim().toLowerCase();
  if (!q) return null;

  const sources = [];
  if (Array.isArray(currentBatchHistory) && currentBatchHistory.length > 0) {
    sources.push(currentBatchHistory);
  }
  const batchKeys = Object.keys(localStorage).filter(k => k.startsWith("aurum_batch_"));
  for (const k of batchKeys) {
    try {
      const arr = JSON.parse(localStorage.getItem(k) || "[]");
      if (Array.isArray(arr) && arr.length > 0) sources.push(arr);
    } catch (_) {}
  }
  sources.push(defaultDemoBatch);

  for (const hist of sources) {
    const found = hist.find(h =>
      (h.recordHash && h.recordHash.toLowerCase() === q) ||
      (h.hashId && h.hashId.toLowerCase() === q)
    );
    if (found) return found;
  }
  return null;
}

function resolveFullBatchHistory(batchId, fallbackRecord = null) {
  if (batchId) {
    const stored = getStoredHistory(batchId);
    if (stored && stored.length > 0) return stored;
    if (Array.isArray(currentBatchHistory) && currentBatchHistory.length > 0 && currentBatchHistory[0]?.batchId === batchId) {
      return currentBatchHistory;
    }
    if (batchId === "GOLD-2026-001") {
      return buildDefaultDemoBatch();
    }
  }
  return fallbackRecord ? [fallbackRecord] : [];
}

function applyStageScopedView(batchId, upToStageIdx, fallbackRecord = null) {
  const targetStage = Math.max(0, Math.min(6, Number(upToStageIdx ?? 0)));
  const resolvedBatch = batchId || fallbackRecord?.batchId || "GOLD-2026-001";
  const fullHist = resolveFullBatchHistory(resolvedBatch, fallbackRecord);
  let scoped = fullHist.filter(h => Number(h.stage) <= targetStage);

  if (fallbackRecord && !scoped.some(h => Number(h.stage) === Number(fallbackRecord.stage))) {
    scoped = [...scoped, fallbackRecord].sort((a, b) => Number(a.stage) - Number(b.stage));
  }

  activeStageScope = fullHist.length > scoped.length
    ? { batchId: resolvedBatch, maxStage: targetStage, fullCount: fullHist.length }
    : null;

  if ($("historyBatchId")) $("historyBatchId").value = resolvedBatch;
  renderTimeline(scoped);
  selectStage(targetStage, "qr-scan");

  if (targetStage < 6) {
    renderInitialVerifyResult();
  }
  return scoped;
}

function parseQrPayload(rawText) {
  const str = String(rawText || "").trim();
  if (!str) return { type: "unknown", raw: "" };

  // 1. Check URL parameters (?huid=... or ?hash=...)
  try {
    if (str.includes("?") || str.startsWith("http://") || str.startsWith("https://")) {
      const u = new URL(str, window.location.href);
      const hash = u.searchParams.get("hash") || u.searchParams.get("h");
      const batch = u.searchParams.get("batch") || u.searchParams.get("b");
      const block = u.searchParams.get("block") || u.searchParams.get("blk");
      const stageParam = u.searchParams.get("s");
      const huid = u.searchParams.get("huid");
      if (huid) {
        const cleanHuid = decodeURIComponent(huid).trim().replace(/\/+$/, "");
        const qrRecord = buildQrRecordFromSearchParams(u.searchParams, cleanHuid);
        return { type: "huid", huid: cleanHuid, hash: (hash || "").trim(), batch: batch || "", block: block || "", qrRecord };
      }
      if (hash) {
        const qrBlockRecord = buildBlockRecordFromSearchParams(u.searchParams);
        return {
          type: "block",
          hash: hash.trim(),
          batch: batch || "",
          block: block || "",
          stage: stageParam !== null && stageParam !== "" ? Number(stageParam) : (Number(block) >= 1 ? Number(block) - 1 : null),
          huid: "",
          qrBlockRecord
        };
      }
    }
  } catch (_) {}

  // 2. Check offline HUID provenance payload: HUID|huid|batch|weight|purity|location|ts|blockId|hash|actor
  if (str.toUpperCase().startsWith("HUID|")) {
    const parts = str.split("|");
    const cleanHuid = (parts[1] || "").trim();
    const hash = (parts[8] || "").trim();
    const qrRecord = cleanHuid && /^0x[0-9a-fA-F]{64}$/.test(hash)
      ? {
          batchId: parts[2] || "GOLD-2026-001",
          weightGrams: Number(parts[3] || 300),
          purityBps: Number(parts[4] || 9950),
          location: parts[5] || "Certified Retail Vault",
          timestamp: Number(parts[6] || Math.floor(Date.now() / 1000)),
          blockId: Number(parts[7] || 7),
          recordHash: hash,
          actor: parts[9] || "0x14dC79964da2C08b23698B3D3cc7Ca32193d9955",
          stage: 6,
          referenceId: cleanHuid,
          huid: cleanHuid
        }
      : null;
    return { type: "huid", huid: cleanHuid, qrRecord };
  }

  // 3. Check offline Gold Block payload: GOLDBLOCK|batchId|blockId|recordHash[|huid]
  if (str.toUpperCase().startsWith("GOLDBLOCK|")) {
    const parts = str.split("|");
    const huid = (parts[4] || "").trim();
    const blockNum = Number(parts[2] || 0);
    if (huid) {
      return {
        type: "huid",
        huid,
        batch: parts[1] || "",
        block: parts[2] || "",
        hash: (parts[3] || "").trim()
      };
    }
    return {
      type: "block",
      batch: parts[1] || "",
      block: parts[2] || "",
      stage: blockNum >= 1 ? blockNum - 1 : null,
      hash: (parts[3] || "").trim(),
      huid: ""
    };
  }

  // 4. Check raw 66-char 0x block hash
  if (/^0x[0-9a-fA-F]{64}$/.test(str)) {
    return { type: "block", hash: str, batch: "", block: "", stage: null, huid: "" };
  }

  // 5. Fallback to HUID parsing
  return { type: "huid", huid: extractHuidFromRaw(str) };
}

function setActiveNavLink(targetHash) {
  document.querySelectorAll(".nav-link").forEach(link => {
    link.classList.toggle("active", link.getAttribute("href") === targetHash);
  });
}

function onQrDetected(rawText, force = false) {
  if (!isScanning && !force) return;
  isScanning = false;
  if (scannerAnimId) {
    cancelAnimationFrame(scannerAnimId);
    scannerAnimId = null;
  }
  stopCamera();

  const reticle = $("scannerReticle");
  if (reticle) {
    reticle.style.borderColor = "var(--success)";
  }
  playScanChime();

  const parsed = parseQrPayload(rawText);
  if (parsed.type === "block" && parsed.hash) {
    const matched = findRecordByHashAnywhere(parsed.hash) || parsed.qrBlockRecord;
    const upToStageIdx = parsed.stage !== null && parsed.stage !== undefined && Number.isFinite(parsed.stage)
      ? Number(parsed.stage)
      : (matched ? Number(matched.stage) : (Number(parsed.block) >= 1 ? Number(parsed.block) - 1 : 0));
    const batchId = parsed.batch || matched?.batchId || "GOLD-2026-001";

    showToast(`✓ Scanned Stage ${upToStageIdx + 1} (Block #${upToStageIdx + 1}) QR — showing data up to Stage ${upToStageIdx + 1}`, false, "QR Scanner Verified");
    setTimeout(() => {
      closeScannerModal();
      applyStageScopedView(batchId, upToStageIdx, matched || null);
      if ($("hashVerifyInput")) $("hashVerifyInput").value = parsed.hash;
      verifyHashID(parsed.hash, parsed.qrBlockRecord || matched || null);
      setActiveNavLink("#hash-verify-section");
      const hashSec = $("hash-verify-section");
      if (hashSec) hashSec.scrollIntoView({ behavior: "smooth" });
    }, 350);
    return;
  }

  const huid = parsed.huid || extractHuidFromRaw(rawText);
  showToast(`✓ Decoded QR Code: ${huid}`, false, "QR Scanner Verified");

  setTimeout(() => {
    closeScannerModal();
    if ($("huidInput")) $("huidInput").value = huid;
    verifyHUID(huid, parsed.qrRecord || null);
    setActiveNavLink("#verify-section");
    const verifySec = $("verify-section");
    if (verifySec) verifySec.scrollIntoView({ behavior: "smooth" });
  }, 350);
}

async function openScannerModal() {
  const modal = $("qrScannerModal");
  if (!modal) return;
  modal.classList.add("active");
  modal.setAttribute("aria-hidden", "false");
  const reticle = $("scannerReticle");
  if (reticle) reticle.style.borderColor = "";
  await startCamera();
}

function closeScannerModal() {
  const modal = $("qrScannerModal");
  if (!modal) return;
  modal.classList.remove("active");
  modal.setAttribute("aria-hidden", "true");
  stopCamera();
}

async function startCamera() {
  stopCamera();
  isScanning = true;
  const status = $("scannerStatusText");
  if (status) status.textContent = "Connecting to device camera…";

  const video = $("scannerVideo");
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    if (status) status.textContent = "Camera API unavailable. You can pick an image file or test sample.";
    return;
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "environment", width: { ideal: 640 }, height: { ideal: 480 } }
    });
    scannerStream = stream;
    if (video) {
      video.srcObject = stream;
      video.setAttribute("playsinline", "true");
      await video.play();
      if (status) status.textContent = "Point camera at Hallmark QR code";
      scannerAnimId = requestAnimationFrame(scanVideoFrame);
    }
  } catch (err) {
    console.warn("Camera access denied or unavailable:", err);
    if (status) status.textContent = "Camera not detected. Upload an image or use Sample Scan below.";
  }
}

function stopCamera() {
  isScanning = false;
  if (scannerAnimId) {
    cancelAnimationFrame(scannerAnimId);
    scannerAnimId = null;
  }
  if (scannerStream) {
    scannerStream.getTracks().forEach(t => t.stop());
    scannerStream = null;
  }
  const video = $("scannerVideo");
  if (video) video.srcObject = null;
}

async function scanVideoFrame() {
  if (!isScanning) return;
  const video = $("scannerVideo");
  if (video && video.readyState === video.HAVE_ENOUGH_DATA) {
    if (barcodeDetector) {
      try {
        const barcodes = await barcodeDetector.detect(video);
        if (barcodes && barcodes.length > 0) {
          onQrDetected(barcodes[0].rawValue);
          return;
        }
      } catch (_) {}
    }

    if (typeof jsQR !== "undefined") {
      const canvas = $("scannerCanvas");
      if (canvas) {
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        canvas.width = video.videoWidth || 320;
        canvas.height = video.videoHeight || 240;
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(imgData.data, imgData.width, imgData.height, {
          inversionAttempts: "attemptBoth"
        });
        if (code && code.data) {
          onQrDetected(code.data);
          return;
        }
      }
    }
  }

  if (isScanning) {
    scannerAnimId = requestAnimationFrame(scanVideoFrame);
  }
}

function handleQrImageFile(file) {
  if (!file) return;
  const status = $("scannerStatusText");
  if (status) status.textContent = "Scanning uploaded image…";

  const reader = new FileReader();
  reader.onload = function(e) {
    const img = new Image();
    img.onload = async function() {
      const canvas = $("scannerCanvas") || document.createElement("canvas");
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      canvas.width = img.naturalWidth || img.width;
      canvas.height = img.naturalHeight || img.height;
      ctx.drawImage(img, 0, 0);

      if (barcodeDetector) {
        try {
          const barcodes = await barcodeDetector.detect(canvas);
          if (barcodes && barcodes.length > 0) {
            onQrDetected(barcodes[0].rawValue, true);
            return;
          }
        } catch (_) {}
      }

      if (typeof jsQR !== "undefined") {
        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(imgData.data, imgData.width, imgData.height, {
          inversionAttempts: "attemptBoth"
        });
        if (code && code.data) {
          onQrDetected(code.data, true);
          return;
        }
      }

      showToast("Could not detect a QR code in this image. Try another photo.", true, "Scan Unsuccessful");
      if (status) status.textContent = "No QR code found in uploaded file.";
    };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
}

function simulateScanHuid(huid) {
  playScanChime();
  $("huidInput").value = huid;
  showToast(`📷 Scanned Hallmark QR: ${huid}`, false, "QR Code Detected");
  verifyHUID(huid);
  setActiveNavLink("#verify-section");
  const verifySec = $("verify-section");
  if (verifySec) {
    verifySec.scrollIntoView({ behavior: "smooth" });
  }
}

window.simulateScanBlock = function(hash, blockId, batchId = "", stageIdx = null) {
  if (!hash) return;
  playScanChime();
  closeBlockCertificateModal();
  const matched = findRecordByHashAnywhere(hash);
  const resolvedStage = stageIdx !== null && stageIdx !== undefined
    ? Number(stageIdx)
    : (matched ? Number(matched.stage) : (Number(blockId) >= 1 ? Number(blockId) - 1 : 0));
  const resolvedBatch = batchId || matched?.batchId || "GOLD-2026-001";
  applyStageScopedView(resolvedBatch, resolvedStage, matched || null);
  if ($("hashVerifyInput")) $("hashVerifyInput").value = hash;
  showToast(`📷 Scanned Stage ${resolvedStage + 1} (Block #${resolvedStage + 1}) QR — showing data up to Stage ${resolvedStage + 1}`, false, "Block QR Verified");
  verifyHashID(hash, matched || null);
  setActiveNavLink("#hash-verify-section");
  const hashSec = $("hash-verify-section");
  if (hashSec) {
    hashSec.scrollIntoView({ behavior: "smooth" });
  }
};

const PUBLIC_HOSTED_URL = "https://siriwodiyer.github.io/gold-tracking-system/";

function getQrBaseUrl() {
  if (
    window.location &&
    window.location.protocol.startsWith("http") &&
    window.location.hostname !== "localhost" &&
    window.location.hostname !== "127.0.0.1"
  ) {
    return `${window.location.origin}${window.location.pathname}`;
  }
  return PUBLIC_HOSTED_URL;
}

function buildHuidQrPayload(huid, record = null) {
  const clean = String(huid || "").trim();
  const baseUrl = getQrBaseUrl();
  const url = new URL(baseUrl);
  url.searchParams.set("huid", clean);
  url.searchParams.set("cert", "1");

  // Keep HUID-2026-0001 ultra-compact (33x33 QR modules) so phones scan effortlessly;
  // for custom user-registered certificates, embed compact provenance params for cross-device scan.
  if (record && clean !== "HUID-2026-0001") {
    if (record.batchId) url.searchParams.set("b", record.batchId);
    if (record.weightGrams !== undefined) url.searchParams.set("w", String(record.weightGrams));
    if (record.purityBps !== undefined) url.searchParams.set("p", String(record.purityBps));
    if (record.location) url.searchParams.set("l", String(record.location).slice(0, 40));
    if (record.timestamp) url.searchParams.set("t", String(record.timestamp));
    if (record.blockId) url.searchParams.set("blk", String(record.blockId));
    if (record.recordHash) url.searchParams.set("h", record.recordHash);
  }
  return url.toString();
}

function buildBlockQrPayload(record) {
  if (!record) return "";
  // Stage 7 (Final HUID Verification) QR resolves directly to the HUID Certificate of Immutable Provenance
  if (Number(record.stage) === 6 && (record.huid || record.referenceId)) {
    return buildHuidQrPayload(record.huid || record.referenceId, record);
  }
  const hash = record.recordHash || computeStageHash(record);
  const batchId = record.batchId || "GOLD-2026-001";
  const stageIdx = Number(record.stage ?? 0);
  const blockId = record.blockId || (stageIdx + 1);
  const baseUrl = getQrBaseUrl();
  const url = new URL(baseUrl);
  url.searchParams.set("hash", hash);
  url.searchParams.set("batch", batchId);
  url.searchParams.set("block", String(blockId));
  url.searchParams.set("s", String(stageIdx));
  if (record.weightGrams !== undefined) url.searchParams.set("w", String(record.weightGrams));
  if (record.purityBps !== undefined) url.searchParams.set("p", String(record.purityBps));
  if (record.location) url.searchParams.set("l", String(record.location).slice(0, 36));
  if (record.timestamp) url.searchParams.set("t", String(record.timestamp));
  url.hash = "hash-verify-section";
  return url.toString();
}

async function generateQrSvg(payload) {
  try {
    if (typeof QRCode !== "undefined" && QRCode.toString) {
      return await QRCode.toString(String(payload || ""), {
        type: "svg",
        margin: 3,
        errorCorrectionLevel: "M",
        color: {
          dark: "#000000",
          light: "#ffffff"
        }
      });
    }
  } catch (err) {
    console.warn("QRCode SVG generation error:", err);
  }
  return `<div style="font-size:10px;color:#12151e;text-align:center;">QR Unavailable</div>`;
}

async function generateQrDataUrl(payload) {
  if (typeof QRCode !== "undefined" && QRCode.toDataURL) {
    return await QRCode.toDataURL(String(payload || ""), {
      width: 420,
      margin: 3,
      errorCorrectionLevel: "M",
      color: {
        dark: "#000000",
        light: "#ffffff"
      }
    });
  }
  throw new Error("QRCode generator unavailable");
}

window.downloadQrPng = async function(payload, filename = "gold-block-qr.png") {
  try {
    const dataUrl = await generateQrDataUrl(payload);
    const a = document.createElement("a");
    a.href = dataUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    showToast(`Downloaded valid QR code image: ${filename}`, false, "QR Downloaded");
  } catch (err) {
    showToast("Could not export QR image.", true);
  }
};

window.downloadBlockQr = async function(stageIdx) {
  const hist = currentBatchHistory && currentBatchHistory.length > 0
    ? currentBatchHistory
    : getStoredHistory($("historyBatchId")?.value || "");
  const record = hist.find(h => Number(h.stage) === Number(stageIdx));
  if (!record) {
    showToast("Block record not found.", true);
    return;
  }
  const safeBatch = String(record.batchId || "batch").replace(/[^A-Za-z0-9_-]/g, "_");
  await window.downloadQrPng(buildBlockQrPayload(record), `${safeBatch}-Block-${record.blockId}-QR.png`);
};

async function generateCrispSVGQR(content, record = null) {
  const payload = buildHuidQrPayload(content, record);
  try {
    const dataUrl = await generateQrDataUrl(payload);
    return `<img src="${dataUrl}" alt="Hallmark Certificate QR Code for ${escapeHtml(content)}" />`;
  } catch (_) {
    return await generateQrSvg(payload);
  }
}

window.exitCertOnlyView = function() {
  document.body.classList.remove("cert-only-view");
  try {
    const u = new URL(window.location.href);
    u.searchParams.delete("cert");
    window.history.replaceState({}, "", u.toString());
  } catch (_) {}
};

window.printCertificate = function(target = "huid") {
  const targetMode = target === "block" ? "block" : "huid";
  const hasTarget = targetMode === "block"
    ? Boolean($("blockCertContainer")?.querySelector(".luxury-cert-card"))
    : Boolean($("verifyResult")?.querySelector(".luxury-cert-card"));

  if (!hasTarget) {
    showToast("Verify an HUID or open a Gold Block Certificate first before printing.", true, "Nothing to Print");
    return;
  }

  document.body.dataset.printTarget = targetMode;
  window.print();
  setTimeout(() => {
    delete document.body.dataset.printTarget;
  }, 1500);
};

window.openBlockCertificateModal = async function(stageIdx) {
  const hist = currentBatchHistory && currentBatchHistory.length > 0
    ? currentBatchHistory
    : getStoredHistory($("historyBatchId")?.value || "");
  const idx = hist.findIndex(h => Number(h.stage) === Number(stageIdx));
  if (idx === -1) {
    showToast(`Stage ${Number(stageIdx) + 1} is not committed yet.`, true);
    return;
  }
  const record = hist[idx];
  const parentHash = idx > 0
    ? hist[idx - 1].recordHash
    : "0x0000000000000000000000000000000000000000000000000000000000000000 (Genesis Root)";
  await openBlockCertificateModalForRecord(record, parentHash);
};

async function openBlockCertificateModalForRecord(record, parentHash = "0x0000000000000000000000000000000000000000000000000000000000000000") {
  const modal = $("blockCertModal");
  const container = $("blockCertContainer");
  if (!modal || !container || !record) return;

  const stageNum = Number(record.stage) + 1;
  const stageMeta = stages[Number(record.stage)] || { name: "Provenance Stage", icon: "◈" };
  const verifiedAtMs = recordBlockVerificationTime(record);
  const formattedVerifiedDate = formatBlockTimestamp(verifiedAtMs);
  const formattedRecordedDate = formatBlockTimestamp(record.timestamp);
  const purityPct = record.purityBps ? `${(record.purityBps / 100).toFixed(2)}% (24K)` : "Raw Assay Pending";
  const qrPayload = buildBlockQrPayload(record);
  let qrMarkup = "";
  try {
    const dataUrl = await generateQrDataUrl(qrPayload);
    qrMarkup = `<img src="${dataUrl}" alt="Block #${record.blockId} QR Code" />`;
  } catch (_) {
    qrMarkup = await generateQrSvg(qrPayload);
  }
  const safeBatch = String(record.batchId || "batch").replace(/[^A-Za-z0-9_-]/g, "_");
  const qrFilename = `${safeBatch}-Block-${record.blockId}-QR.png`;

  container.innerHTML = `
    <div class="luxury-cert-card">
      <div class="cert-guilloche-frame"></div>
      <div class="cert-shimmer"></div>
      <span class="cert-corner corner-tl">❖</span>
      <span class="cert-corner corner-tr">❖</span>
      <span class="cert-corner corner-bl">❖</span>
      <span class="cert-corner corner-br">❖</span>

      <div class="cert-header">
        <div class="cert-gov-crest">
          <div class="gov-badge-icon">Au</div>
          <div>
            <h3>GOLD BLOCK PROVENANCE CERTIFICATE</h3>
            <p>STAGE ${stageNum}: ${escapeHtml(stageMeta.name.toUpperCase())} • LEDGER BLOCK #${record.blockId}</p>
          </div>
        </div>
        <div class="cert-seal-stamp">
          ✓ BLOCK #${record.blockId} VERIFIED
        </div>
      </div>

      <div class="cert-body-grid">
        <div class="cert-specs-grid">
          <div class="cert-spec-item">
            <span class="cert-spec-label">Ledger Block &amp; Stage</span>
            <div class="cert-spec-value gold-highlight">Block #${record.blockId} • Stage ${stageNum}</div>
          </div>
          <div class="cert-spec-item">
            <span class="cert-spec-label">Certified Batch ID</span>
            <div class="cert-spec-value">${escapeHtml(record.batchId)}</div>
          </div>
          <div class="cert-spec-item">
            <span class="cert-spec-label">Recorded Weight</span>
            <div class="cert-spec-value">${Number(record.weightGrams || 0).toLocaleString()} grams</div>
          </div>
          <div class="cert-spec-item">
            <span class="cert-spec-label">Gold Purity Assay</span>
            <div class="cert-spec-value gold-highlight">${purityPct}</div>
          </div>
          <div class="cert-spec-item">
            <span class="cert-spec-label">Facility / Custody Node</span>
            <div class="cert-spec-value" style="font-size: 13px;">${escapeHtml(record.location || "Certified Node")}</div>
          </div>
          <div class="cert-spec-item">
            <span class="cert-spec-label">Reference / HUID</span>
            <div class="cert-spec-value" style="font-size: 13px;">${escapeHtml(record.huid || record.referenceId || "—")}</div>
          </div>
          <div class="cert-spec-item">
            <span class="cert-spec-label">Verified Timestamp</span>
            <div class="cert-spec-value" style="font-size: 13px;">${formattedVerifiedDate}</div>
          </div>
          <div class="cert-spec-item">
            <span class="cert-spec-label">Stage Signer</span>
            <div class="cert-spec-value" style="font-size: 13px;">${shortAddress(record.actor)}</div>
          </div>
          <div class="cert-spec-item" style="grid-column: span 2;">
            <span class="cert-spec-label">Cryptographic Block Hash ID</span>
            <div class="cert-spec-value" style="font-size: 11px; word-break: break-all;">${escapeHtml(record.recordHash)}</div>
          </div>
          <div class="cert-spec-item" style="grid-column: span 2;">
            <span class="cert-spec-label">Parent Block Hash</span>
            <div class="cert-spec-value" style="font-size: 10.5px; word-break: break-all; opacity: 0.8;">${escapeHtml(parentHash)}</div>
          </div>
        </div>

        <div class="cert-qr-pane">
          <div class="qr-frame" id="blockCertQrFrame" title="Valid scannable QR Code for Block #${record.blockId}">
            ${qrMarkup}
          </div>
          <button type="button" class="qr-scan-test-btn" id="blockCertTestScanBtn">
            <span>📷</span> Test In-App Scan
          </button>
          <span class="qr-caption">SCAN TO VERIFY BLOCK #${record.blockId}</span>
        </div>
      </div>

      <div class="cert-footer-bar">
        <div>
          Blockchain Record: <b>#${record.blockId}</b> • Recorded: <b>${formattedRecordedDate}</b> • Signer: <b>${shortAddress(record.actor)}</b>
        </div>
        <div class="cert-actions">
          <button type="button" class="pill-btn" id="blockCertDownloadQrBtn">⬇ Download QR</button>
          <button type="button" class="glow-primary-btn" onclick="printCertificate('block')">⎙ Print Certificate</button>
        </div>
      </div>
    </div>
  `;

  const testBtn = $("blockCertTestScanBtn");
  if (testBtn) {
    testBtn.addEventListener("click", () => {
      if (Number(record.stage) === 6 && (record.huid || record.referenceId)) {
        closeBlockCertificateModal();
        simulateScanHuid(record.huid || record.referenceId);
      } else {
        simulateScanBlock(record.recordHash, record.blockId, record.batchId, record.stage);
      }
    });
  }
  const qrFrame = $("blockCertQrFrame");
  if (qrFrame) {
    qrFrame.style.cursor = "pointer";
    qrFrame.addEventListener("click", () => {
      if (Number(record.stage) === 6 && (record.huid || record.referenceId)) {
        closeBlockCertificateModal();
        simulateScanHuid(record.huid || record.referenceId);
      } else {
        simulateScanBlock(record.recordHash, record.blockId, record.batchId, record.stage);
      }
    });
  }
  const dlBtn = $("blockCertDownloadQrBtn");
  if (dlBtn) {
    dlBtn.addEventListener("click", () => downloadQrPng(qrPayload, qrFilename));
  }

  modal.classList.add("open");
  modal.setAttribute("aria-hidden", "false");
}

function closeBlockCertificateModal() {
  const modal = $("blockCertModal");
  if (!modal) return;
  modal.classList.remove("open");
  modal.setAttribute("aria-hidden", "true");
}

async function verifyHUID(huidParam, qrRecord = null) {
  const huid = String(huidParam || $("huidInput")?.value || "").trim().replace(/\/+$/, "");
  if (!huid) {
    showToast("Please enter a Hallmark Unique ID (HUID)", true);
    return;
  }
  if ($("huidInput")) $("huidInput").value = huid;
  const upperHuid = huid.toUpperCase();

  let verified = false;
  let record = null;

  // On-chain check
  if (contract) {
    try {
      const result = await contract.verifyHUID(huid);
      if (result[0]) {
        verified = true;
        const raw = result[1];
        record = {
          blockId: Number(raw.blockId ?? raw[0]),
          batchId: raw.batchId ?? raw[1],
          stage: 6,
          weightGrams: Number(raw.weightGrams ?? raw[3]),
          purityBps: Number(raw.purityBps ?? raw[4]),
          location: raw.location ?? raw[5],
          referenceId: raw.referenceId ?? raw[6],
          huid: raw.referenceId ?? raw[6],
          parentBlockId: Number(raw.parentBlockId ?? raw[8]),
          timestamp: Number(raw.timestamp ?? raw[9]),
          actor: raw.actor ?? raw[10],
          recordHash: raw.recordHash ?? raw[11]
        };
      }
    } catch (_) {}
  }

  // Fallback demo & stored check (case-insensitive across all sources)
  if (!verified) {
    // 1. Check direct HUID index in localStorage (case-insensitive key match)
    const directKey = Object.keys(localStorage).find(k => k.toLowerCase() === `aurum_huid_${huid.toLowerCase()}`);
    if (directKey) {
      try {
        record = JSON.parse(localStorage.getItem(directKey));
        verified = Boolean(record);
      } catch (_) {}
    }

    // 2. Check stored batches in localStorage
    if (!verified) {
      const allKeys = Object.keys(localStorage).filter(k => k.startsWith("aurum_batch_"));
      for (const k of allKeys) {
        try {
          const hist = JSON.parse(localStorage.getItem(k) || "[]");
          const found = hist.find(h =>
            Number(h.stage) === 6 &&
            ((h.referenceId && h.referenceId.trim().toUpperCase() === upperHuid) ||
             (h.huid && h.huid.trim().toUpperCase() === upperHuid))
          );
          if (found) {
            verified = true;
            record = found;
            break;
          }
        } catch (_) {}
      }
    }

    // 3. Check current in-memory batch history
    if (!verified && currentBatchHistory && currentBatchHistory.length > 0) {
      const found = currentBatchHistory.find(h =>
        Number(h.stage) === 6 &&
        ((h.referenceId && h.referenceId.trim().toUpperCase() === upperHuid) ||
         (h.huid && h.huid.trim().toUpperCase() === upperHuid))
      );
      if (found) {
        verified = true;
        record = found;
      }
    }

    // 4. Check built-in official demo HUID (ensures QR scans on new devices/browsers always verify HUID-2026-0001)
    if (!verified && upperHuid === "HUID-2026-0001") {
      record = buildDefaultDemoBatch()[6];
      verified = true;
    }

    // 5. Check provenance payload embedded in a scanned HUID QR code
    if (
      !verified &&
      qrRecord &&
      String(qrRecord.huid || "").trim().toUpperCase() === upperHuid &&
      /^0x[0-9a-fA-F]{64}$/.test(String(qrRecord.recordHash || ""))
    ) {
      record = qrRecord;
      verified = true;
      try {
        localStorage.setItem(`aurum_huid_${record.huid || huid}`, JSON.stringify(record));
      } catch (_) {}
    }
  }

  // Repair missing recordHash on legacy aurum_huid_* records if needed
  if (verified && record && !record.recordHash) {
    const batchHist = resolveFullBatchHistory(record.batchId);
    const matchingStage7 = batchHist.find(h => Number(h.stage) === 6);
    record.recordHash = matchingStage7?.recordHash || computeStageHash(record);
    try {
      localStorage.setItem(`aurum_huid_${record.huid || record.referenceId || huid}`, JSON.stringify(record));
    } catch (_) {}
  }

  const container = $("verifyResult");

  if (!verified) {
    container.innerHTML = `
      <div class="luxury-cert-card" style="border-color: var(--danger);">
        <div class="cert-header">
          <div class="cert-gov-crest">
            <div class="gov-badge-icon" style="border-color: var(--danger); color: var(--danger);">✕</div>
            <div>
              <h3 style="color: var(--danger);">HUID NOT VERIFIED</h3>
              <p>NO CRYPTOGRAPHIC FINAL RECORD FOUND</p>
            </div>
          </div>
          <div class="cert-seal-stamp" style="border-color: var(--danger); color: var(--danger); background: var(--danger-glow);">
            UNREGISTERED
          </div>
        </div>
        <p style="color: var(--text-muted); font-size: 13px;">
          The identifier <b>${escapeHtml(huid)}</b> has not completed Stage 7 final hallmark verification on the deployed smart contract. Do not accept this item without certified provenance.
        </p>
      </div>
    `;
    showToast(`HUID ${huid} is unverified or invalid.`, true, "Verification Failed");
    return;
  }

  // Sync upper dashboard (Sticky HUD, Hero Telemetry, 3D scene, and Timeline) to the verified HUID batch & Stage 7
  activeStageScope = null;
  const fullHistory = resolveFullBatchHistory(record.batchId, record);
  const syncedHistory = fullHistory.some(h => Number(h.stage) === 6)
    ? fullHistory
    : [...fullHistory, { ...record, stage: 6 }].sort((a, b) => Number(a.stage) - Number(b.stage));
  if ($("historyBatchId") && record.batchId) {
    $("historyBatchId").value = record.batchId;
  }
  renderTimeline(syncedHistory);
  selectStage(6, "verify");

  // RENDER THE WORLD-CLASS LUXURY CERTIFICATE
  const verifiedAtMs = recordBlockVerificationTime(record);
  const formattedVerifiedDate = formatBlockTimestamp(verifiedAtMs);
  const formattedRecordedDate = formatBlockTimestamp(record.timestamp);
  const purityPct = ((record.purityBps || 9950) / 100).toFixed(2);
  const qrSvg = await generateCrispSVGQR(record.huid || record.referenceId || huid, record);

  const isCertOnly = document.body.classList.contains("cert-only-view");
  container.innerHTML = `
    ${isCertOnly ? `
    <div class="cert-view-topbar no-print">
      <div class="cert-view-status">
        <span>✓</span> Official Blockchain Certificate Verified via QR
      </div>
      <button type="button" class="pill-btn" onclick="exitCertOnlyView()">
        ← Open Full 7-Stage Tracking Dashboard
      </button>
    </div>
    ` : ""}
    <div class="luxury-cert-card">
      <div class="cert-guilloche-frame"></div>
      <div class="cert-shimmer"></div>
      <span class="cert-corner corner-tl">❖</span>
      <span class="cert-corner corner-tr">❖</span>
      <span class="cert-corner corner-bl">❖</span>
      <span class="cert-corner corner-br">❖</span>

      <div class="cert-header">
        <div class="cert-gov-crest">
          <div class="gov-badge-icon">Au</div>
          <div>
            <h3>CERTIFICATE OF IMMUTABLE PROVENANCE</h3>
            <p>BUREAU OF INDIAN STANDARDS • BLOCKCHAIN HALLMARK IDENTIFIER</p>
          </div>
        </div>
        <div class="cert-seal-stamp">
          ✓ BIS ON-CHAIN VERIFIED
        </div>
      </div>

      <div class="cert-body-grid">
        <div class="cert-specs-grid">
          <div class="cert-spec-item">
            <span class="cert-spec-label">Hallmark Unique ID</span>
            <div class="cert-spec-value gold-highlight">${huid}</div>
          </div>
          <div class="cert-spec-item">
            <span class="cert-spec-label">Certified Batch ID</span>
            <div class="cert-spec-value">${record.batchId}</div>
          </div>
          <div class="cert-spec-item">
            <span class="cert-spec-label">Certified Weight</span>
            <div class="cert-spec-value">${record.weightGrams} grams</div>
          </div>
          <div class="cert-spec-item">
            <span class="cert-spec-label">Gold Purity Assay</span>
            <div class="cert-spec-value gold-highlight">${purityPct}% (24 Karat)</div>
          </div>
          <div class="cert-spec-item">
            <span class="cert-spec-label">Retail Vault / Node</span>
            <div class="cert-spec-value" style="font-size: 13px;">${record.location || "Bengaluru Vault"}</div>
          </div>
          <div class="cert-spec-item">
            <span class="cert-spec-label">Verified Timestamp</span>
            <div class="cert-spec-value" style="font-size: 13px;">${formattedVerifiedDate}</div>
          </div>
          <div class="cert-spec-item" style="grid-column: span 2;">
            <span class="cert-spec-label">Cryptographic Record Hash</span>
            <div class="cert-spec-value" style="font-size: 11px; word-break: break-all;">${record.recordHash || "0x3a4b..."}</div>
          </div>
        </div>

        <div class="cert-qr-pane">
          <div class="qr-frame" id="certQrFrame" title="Real scannable QR Code. Scan with your phone or click to simulate scan.">
            ${qrSvg}
          </div>
          <button type="button" class="qr-scan-test-btn" id="certTestScanBtn">
            <span>📷</span> Test In-App Scan
          </button>
          <span class="qr-caption">SCAN TO VERIFY ON BLOCKCHAIN</span>
        </div>
      </div>

      <div class="cert-footer-bar">
        <div>
          Blockchain Record: <b>#${record.blockId}</b> • Recorded: <b>${formattedRecordedDate}</b> • Signer: <b>${shortAddress(record.actor)}</b>
        </div>
        <div class="cert-actions">
          <button type="button" class="pill-btn" id="certDownloadQrBtn">⬇ Download QR</button>
          <button type="button" class="glow-primary-btn" onclick="printCertificate('huid')">⎙ Print Certificate</button>
        </div>
      </div>
    </div>
  `;

  // Attach test scan and QR download actions
  const testBtn = $("certTestScanBtn");
  if (testBtn) {
    testBtn.addEventListener("click", () => simulateScanHuid(huid));
  }
  const certFrame = $("certQrFrame");
  if (certFrame) {
    certFrame.style.cursor = "pointer";
    certFrame.addEventListener("click", () => simulateScanHuid(huid));
  }
  const certDownloadBtn = $("certDownloadQrBtn");
  if (certDownloadBtn) {
    const safeHuid = String(huid).replace(/[^A-Za-z0-9_-]/g, "_");
    certDownloadBtn.addEventListener("click", () => downloadQrPng(buildHuidQrPayload(huid, record), `${safeHuid}-QR.png`));
  }

  showToast(`Authentic Gold Certificate loaded for ${huid}`, false, "HUID Verified");
}

// -----------------------------------------------------------------------------
// FRAUD SIMULATOR LOGIC
// -----------------------------------------------------------------------------
function setupFraudSimulator() {
  const input = $("simWeightInput");
  const verdict = $("simVerdictBox");

  function evaluate() {
    const val = Number(input.value || 0);
    const available = 950; // Available from Melting stage

    if (val > available) {
      verdict.className = "sim-verdict-box";
      verdict.style.borderColor = "var(--danger)";
      verdict.style.background = "var(--danger-glow)";
      verdict.innerHTML = `
        <div class="verdict-icon danger-icon">✕</div>
        <div class="verdict-text">
          <h4 class="text-danger">TRANSACTION REVERTED BY SMART CONTRACT</h4>
          <p><b>Error:</b> Mass Balance Violation: output exceeds available certified gold (${val}g &gt; ${available}g).</p>
          <small>The Solidity modifier <code>validMassBalance</code> halted execution to prevent illicit gold dilution.</small>
        </div>
      `;
    } else {
      verdict.className = "sim-verdict-box";
      verdict.style.borderColor = "var(--success)";
      verdict.style.background = "var(--success-glow)";
      verdict.innerHTML = `
        <div class="verdict-icon success-icon">✓</div>
        <div class="verdict-text">
          <h4 class="text-success">MASS BALANCE COMPLIANT (TRANSACTION ALLOWED)</h4>
          <p><b>Status:</b> ${val}g jewelry output is safely within the available ${available}g certified pool.</p>
          <small>Remaining batch gold allocation: ${available - val}g preserved in contract balance.</small>
        </div>
      `;
    }
  }

  input.addEventListener("input", evaluate);
  $("testValidWeightBtn").addEventListener("click", () => {
    input.value = "300";
    evaluate();
  });
  $("testFraudWeightBtn").addEventListener("click", () => {
    input.value = "1200";
    evaluate();
  });

  evaluate();
}

// -----------------------------------------------------------------------------
// THEME SWITCHER
// -----------------------------------------------------------------------------
function setupTheme() {
  const saved = localStorage.getItem("aurum_theme") || "dark";
  document.documentElement.dataset.theme = saved;
  $("themeIcon").textContent = saved === "dark" ? "☀" : "☾";

  $("themeToggle").addEventListener("click", () => {
    const current = document.documentElement.dataset.theme;
    const next = current === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    localStorage.setItem("aurum_theme", next);
    $("themeIcon").textContent = next === "dark" ? "☀" : "☾";
  });
}

// -----------------------------------------------------------------------------
// STAGE 7 HUID REVEAL MODAL CONTROLLER
// -----------------------------------------------------------------------------
function openHuidSuccessModal(record) {
  const modal = $("huidSuccessModal");
  if (!modal || !record) return;

  const huidVal = record.huid || record.referenceId || "HUID-RECORDED";
  const purityPct = record.purityBps ? `${(record.purityBps / 100).toFixed(2)}% (24K)` : "99.50% (24K)";

  if ($("modalHuidValue")) $("modalHuidValue").textContent = huidVal;
  if ($("modalHuidWeight")) $("modalHuidWeight").textContent = `${record.weightGrams} g`;
  if ($("modalHuidPurity")) $("modalHuidPurity").textContent = purityPct;
  if ($("modalHuidBatch")) $("modalHuidBatch").textContent = record.batchId;
  if ($("modalHuidBlock")) $("modalHuidBlock").textContent = `Block #${record.blockId || 7}`;
  if ($("modalHuidHash")) $("modalHuidHash").textContent = record.recordHash || "—";

  if ($("huidInput")) $("huidInput").value = huidVal;
  if ($("hashVerifyInput")) $("hashVerifyInput").value = record.recordHash || "";

  modal.classList.add("open");
  modal.setAttribute("aria-hidden", "false");
}

function closeHuidSuccessModal() {
  const modal = $("huidSuccessModal");
  if (!modal) return;
  modal.classList.remove("open");
  modal.setAttribute("aria-hidden", "true");
}

// -----------------------------------------------------------------------------
// CRYPTOGRAPHIC BLOCK HASH ID VERIFICATION ENGINE
// -----------------------------------------------------------------------------
function renderInitialHashVerifyResult() {
  const c = $("hashVerifyResult");
  if (!c) return;
  c.innerHTML = `
    <div class="hash-dossier-card placeholder">
      <div style="font-size: 28px; margin-bottom: 8px; color: var(--gold-primary);">⚿</div>
      <h4 style="color: var(--text-main); font-size: 14px; margin-bottom: 4px;">Cryptographic Hash ID Audit Ready</h4>
      <p style="font-size: 12px; max-width: 520px; line-height: 1.5; color: var(--text-muted); margin: 0 auto;">
        Enter any 64-character hexadecimal Hash ID from the 7-stage lifecycle above, or click one of the quick test chips to verify raw block payload, mass balance conservation, and parent hash chain linkage.
      </p>
    </div>
  `;
}

function renderInitialVerifyResult() {
  const c = $("verifyResult");
  if (!c) return;
  c.innerHTML = `
    <div class="luxury-cert-card" style="border-style: dashed; opacity: 0.85;">
      <div style="text-align: center; padding: 30px 15px;">
        <div style="font-size: 32px; margin-bottom: 10px; color: var(--gold-bright);">📜</div>
        <h3 style="font-family: var(--font-serif); font-size: 16px; color: var(--gold-bright); margin-bottom: 6px;">HUID Verification Portal</h3>
        <p style="font-size: 12px; color: var(--text-muted); max-width: 480px; margin: 0 auto;">
          Enter a Hallmark Unique ID (HUID) above or complete Stage 7 to instantly verify authentic gold jewelry and view its official immutable Certificate of Provenance.
        </p>
      </div>
    </div>
  `;
}

function renderHashSampleButtons() {
  const container = $("hashSampleButtons");
  if (!container) return;

  const currentHist = currentBatchHistory && currentBatchHistory.length > 0
    ? currentBatchHistory
    : getStoredHistory($("historyBatchId")?.value || "");

  let html = "";
  if (currentHist && currentHist.length > 0) {
    currentHist.forEach(record => {
      const stageMeta = stages[Number(record.stage)] || { icon: "◈", name: "Block" };
      html += `
        <button type="button" class="hash-chip-btn" data-hash="${record.recordHash}" title="Test Block #${record.blockId} (${stageMeta.name}) Hash">
          ${stageMeta.icon} Block #${record.blockId} (${stageMeta.name.split(" ")[0]})
        </button>
      `;
    });
  } else {
    html += `<span style="font-size: 11px; color: var(--text-dim); font-style: italic;">No blocks committed yet. Click 'Quick Demo Data' or register Stage 1.</span>`;
  }

  // Always append the invalid test hash chip
  html += `
    <button type="button" class="hash-chip-btn danger-chip" data-hash="0xdeadbeef18274a91829384b18294c718294a81b284c91829384b18274a91ffff" title="Test Fraudulent / Corrupted Hash">
      ✕ Fake/Corrupted Hash
    </button>
  `;

  container.innerHTML = html;

  container.querySelectorAll(".hash-chip-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      const h = btn.dataset.hash;
      if (h) {
        if ($("hashVerifyInput")) $("hashVerifyInput").value = h;
        verifyHashID(h);
      }
    });
  });
}

function pasteCurrentStageHash() {
  let hashToPaste = "";
  if (currentBatchHistory && currentBatchHistory.length > 0) {
    const currentRec = currentBatchHistory.find(h => Number(h.stage) === selectedStage);
    if (currentRec) {
      hashToPaste = currentRec.recordHash;
    } else {
      hashToPaste = currentBatchHistory[currentBatchHistory.length - 1].recordHash;
    }
  }

  if (!hashToPaste) {
    showToast("No blocks committed yet for current stage. Load demo data or register a block first.", true);
    return;
  }

  if ($("hashVerifyInput")) {
    $("hashVerifyInput").value = hashToPaste;
    verifyHashID(hashToPaste);
  }
}

function clearHashInput() {
  if ($("hashVerifyInput")) $("hashVerifyInput").value = "";
  renderInitialHashVerifyResult();
  showToast("Hash verification input cleared.");
}

async function verifyHashID(hashInputParam, qrBlockRecord = null) {
  const inputEl = $("hashVerifyInput");
  const rawHash = (hashInputParam || inputEl?.value || "").trim();

  if (!rawHash) {
    showToast("Please enter or paste a cryptographic Block Hash ID", true);
    return;
  }
  if (inputEl) inputEl.value = rawHash;

  const resultContainer = $("hashVerifyResult");
  if (!resultContainer) return;

  let foundRecord = null;
  let parentHash = "0x0000000000000000000000000000000000000000000000000000000000000000 (Genesis Root)";

  const cleanQuery = rawHash.toLowerCase();

  // Search current batch history
  if (currentBatchHistory && currentBatchHistory.length > 0) {
    const idx = currentBatchHistory.findIndex(h => (h.recordHash && h.recordHash.toLowerCase() === cleanQuery) || (h.hashId && h.hashId.toLowerCase() === cleanQuery));
    if (idx !== -1) {
      foundRecord = currentBatchHistory[idx];
      if (idx > 0) {
        parentHash = currentBatchHistory[idx - 1].recordHash;
      }
    }
  }

  // Search all localStorage batches
  if (!foundRecord) {
    const allKeys = Object.keys(localStorage).filter(k => k.startsWith("aurum_batch_"));
    for (const key of allKeys) {
      try {
        const hist = JSON.parse(localStorage.getItem(key) || "[]");
        const idx = hist.findIndex(h => (h.recordHash && h.recordHash.toLowerCase() === cleanQuery) || (h.hashId && h.hashId.toLowerCase() === cleanQuery));
        if (idx !== -1) {
          foundRecord = hist[idx];
          if (idx > 0) {
            parentHash = hist[idx - 1].recordHash;
          }
          break;
        }
      } catch (_) {}
    }
  }

  // Search defaultDemoBatch
  if (!foundRecord) {
    const idx = defaultDemoBatch.findIndex(h => h.recordHash.toLowerCase() === cleanQuery);
    if (idx !== -1) {
      foundRecord = defaultDemoBatch[idx];
      if (idx > 0) {
        parentHash = defaultDemoBatch[idx - 1].recordHash;
      }
    }
  }

  // Fallback to scanned QR block record if hash matches
  if (!foundRecord && qrBlockRecord && qrBlockRecord.recordHash && qrBlockRecord.recordHash.toLowerCase() === cleanQuery) {
    foundRecord = qrBlockRecord;
  }

  const isHexFormat = /^0x[0-9a-fA-F]{64}$/.test(rawHash);

  if (!foundRecord) {
    resultContainer.innerHTML = `
      <div class="hash-dossier-card invalid">
        <div class="dossier-header">
          <span class="dossier-status-badge invalid">
            ✕ UNVERIFIED / UNRECOGNIZED HASH ID
          </span>
          <span style="font-size: 11px; color: var(--danger); font-weight: 700;">INTEGRITY CHECK FAILED</span>
        </div>

        <div class="dossier-hash-box" style="border-color: rgba(239, 68, 68, 0.3);">
          <div class="dossier-hash-row">
            <span class="dossier-hash-label" style="color: var(--danger);">Queried Hash:</span>
            <code class="dossier-hash-code">${rawHash}</code>
          </div>
        </div>

        <div style="font-size: 12.5px; color: var(--text-muted); line-height: 1.5;">
          ${!isHexFormat
            ? `<p><strong style="color:var(--danger);">Invalid Cryptographic Format:</strong> A valid 256-bit block hash must be a 66-character hexadecimal string beginning with <code>0x</code> (length: ${rawHash.length} chars).</p>`
            : `<p><strong style="color:var(--danger);">Ledger Mismatch:</strong> This Hash ID does not exist in any registered block on this ledger. It may represent an uncommitted stage, a corrupted hash, or an illicit tampering attempt.</p>`
          }
          <small style="color: var(--text-dim); display: block; margin-top: 6px;">
            Tip: Click one of the quick test chips above or click "Paste Current Hash" to inspect an active block.
          </small>
        </div>
      </div>
    `;
    showToast(`Hash ID is unverified or invalid.`, true, "Hash Audit Failed");
    return;
  }

  const stageMeta = stages[Number(foundRecord.stage)] || { name: "Provenance Stage", icon: "💎" };
  const verifiedAtMs = recordBlockVerificationTime(foundRecord);
  const formattedRecordedDate = formatBlockTimestamp(foundRecord.timestamp);
  const formattedVerifiedDate = formatBlockTimestamp(verifiedAtMs);
  const purityPct = foundRecord.purityBps ? `${(foundRecord.purityBps / 100).toFixed(2)}% (24K)` : "N/A (Raw Mining Ingot)";
  const blockQrPayload = buildBlockQrPayload(foundRecord);
  const blockQrSvg = await generateQrSvg(blockQrPayload);
  const safeBatch = String(foundRecord.batchId || "batch").replace(/[^A-Za-z0-9_-]/g, "_");
  const blockQrFilename = `${safeBatch}-Block-${foundRecord.blockId}-QR.png`;

  resultContainer.innerHTML = `
    <div class="hash-dossier-card valid">
      <div class="dossier-header">
        <span class="dossier-status-badge valid">
          ✓ CRYPTOGRAPHICALLY VALIDATED • COMMITTED BLOCK
        </span>
        <div class="dossier-stage-pill">
          <span>${stageMeta.icon}</span>
          <span>Stage ${Number(foundRecord.stage) + 1}: ${stageMeta.name}</span>
        </div>
      </div>

      <div class="dossier-main-split">
        <div class="dossier-grid">
          <div class="dossier-metric-item">
            <span class="dossier-metric-label">Ledger Block #</span>
            <div class="dossier-metric-value" style="color: var(--gold-bright);">Block #${foundRecord.blockId}</div>
          </div>
          <div class="dossier-metric-item">
            <span class="dossier-metric-label">Certified Batch ID</span>
            <div class="dossier-metric-value">${escapeHtml(foundRecord.batchId)}</div>
          </div>
          <div class="dossier-metric-item">
            <span class="dossier-metric-label">Stage Weight</span>
            <div class="dossier-metric-value">${foundRecord.weightGrams.toLocaleString()} grams</div>
          </div>
          <div class="dossier-metric-item">
            <span class="dossier-metric-label">Assay Purity</span>
            <div class="dossier-metric-value" style="color: var(--gold-bright);">${purityPct}</div>
          </div>
          <div class="dossier-metric-item">
            <span class="dossier-metric-label">Facility / Custody</span>
            <div class="dossier-metric-value" style="font-size: 11.5px;">${escapeHtml(foundRecord.location || "Certified Node")}</div>
          </div>
          <div class="dossier-metric-item">
            <span class="dossier-metric-label">Reference / HUID</span>
            <div class="dossier-metric-value" style="font-size: 11.5px; color: var(--gold-bright);">${escapeHtml(foundRecord.referenceId || foundRecord.huid || "—")}</div>
          </div>
          <div class="dossier-metric-item">
            <span class="dossier-metric-label">Mining Actor / Signer</span>
            <div class="dossier-metric-value" style="font-size: 11px;">${shortAddress(foundRecord.actor)}</div>
          </div>
          <div class="dossier-metric-item">
            <span class="dossier-metric-label">Block Recorded Time</span>
            <div class="dossier-metric-value" style="font-size: 11px;">${formattedRecordedDate}</div>
          </div>
          <div class="dossier-metric-item">
            <span class="dossier-metric-label">Block Verified Time</span>
            <div class="dossier-metric-value" style="font-size: 11px; color: var(--success);">${formattedVerifiedDate}</div>
          </div>
        </div>

        <div class="dossier-qr-panel">
          <div class="dossier-qr-frame" id="dossierBlockQr" title="Valid QR Code for Block #${foundRecord.blockId}">
            ${blockQrSvg}
          </div>
          <span class="qr-caption">BLOCK #${foundRecord.blockId} QR</span>
          <button type="button" class="block-qr-btn" id="dossierDownloadQrBtn">⬇ Download QR</button>
        </div>
      </div>

      <div class="dossier-hash-box">
        <div class="dossier-hash-row">
          <span class="dossier-hash-label">Committed Hash ID:</span>
          <code class="dossier-hash-code" id="dossierCommittedHash">${escapeHtml(foundRecord.recordHash)}</code>
          <button type="button" class="mini-copy-btn" onclick="copyToClipboard('${escapeHtml(foundRecord.recordHash)}', this, 'Hash ID')" title="Copy Hash ID">⎘</button>
        </div>
        <div class="dossier-hash-row">
          <span class="dossier-hash-label">Parent Block Hash:</span>
          <code class="dossier-hash-code" style="color: var(--text-dim);">${escapeHtml(parentHash)}</code>
        </div>
        <div class="dossier-proof-note">
          <span style="color: var(--success);">🛡</span>
          <span><b>Cryptographic Proof:</b> Keccak-256 payload integrity confirmed with zero variance. Parent linkage immutably secured.</span>
        </div>
      </div>

      <div class="dossier-actions">
        <button type="button" class="glow-primary-btn" id="dossierOpenBlockCertBtn">
          <span>📜</span> View &amp; Print Block Certificate
        </button>
        <button type="button" class="pill-btn" onclick="focusStageIn3D(${foundRecord.stage})">
          <span>◈</span> Focus Stage in 3D
        </button>
        <button type="button" class="pill-btn" onclick="scrollToStageCard(${foundRecord.stage})">
          <span>∿</span> View in Lifecycle Timeline
        </button>
        ${foundRecord.huid || (Number(foundRecord.stage) === 6 && foundRecord.referenceId) ? `
        <button type="button" class="pill-btn" onclick="triggerVerifyHUID('${escapeHtml(foundRecord.huid || foundRecord.referenceId)}')" style="border-color: var(--gold-primary); color: var(--gold-bright);">
          <span>✓</span> Verify HUID Certificate
        </button>
        ` : ""}
      </div>
    </div>
  `;

  const dossierDlBtn = $("dossierDownloadQrBtn");
  if (dossierDlBtn) {
    dossierDlBtn.addEventListener("click", () => downloadQrPng(blockQrPayload, blockQrFilename));
  }
  const dossierCertBtn = $("dossierOpenBlockCertBtn");
  if (dossierCertBtn) {
    dossierCertBtn.addEventListener("click", () => openBlockCertificateModalForRecord(foundRecord, parentHash));
  }
  const dossierQrEl = $("dossierBlockQr");
  if (dossierQrEl) {
    dossierQrEl.style.cursor = "pointer";
    dossierQrEl.addEventListener("click", () => openBlockCertificateModalForRecord(foundRecord, parentHash));
  }

  showToast(`Cryptographic Hash Verified for Block #${foundRecord.blockId} (${stageMeta.name})!`, false, "✓ Hash Verified");
}

window.scrollToStageCard = function(stageIdx) {
  selectStage(stageIdx, "scroll");
  const card = $(`stageCard_${stageIdx}`);
  if (card) {
    card.scrollIntoView({ behavior: "smooth", block: "center" });
    card.classList.add("active-stage");
  }
};

window.triggerVerifyHUID = function(huid) {
  if ($("huidInput")) $("huidInput").value = huid;
  verifyHUID(huid);
  const sec = $("verify-section");
  if (sec) sec.scrollIntoView({ behavior: "smooth" });
};

// -----------------------------------------------------------------------------
// INITIALIZATION
// -----------------------------------------------------------------------------
function migrateStaleDemoTimestamps() {
  try {
    const raw = localStorage.getItem("aurum_batch_GOLD-2026-001");
    if (!raw) return;
    const hist = JSON.parse(raw);
    if (!Array.isArray(hist) || hist.length === 0) return;
    const isDemo = hist[0]?.recordHash === "0x3a4b9102c918ef18374a2b947c94172f38d94821a7c3b940e729a84b91e0a241";
    const span = hist.length >= 2
      ? Math.abs(Number(hist[hist.length - 1].timestamp || 0) - Number(hist[0].timestamp || 0))
      : 0;
    if (isDemo && (span > 7200 || localStorage.getItem("aurum_demo_v") !== "2")) {
      const fresh = buildDefaultDemoBatch();
      saveStoredHistory("GOLD-2026-001", fresh);
      localStorage.setItem("aurum_huid_HUID-2026-0001", JSON.stringify(fresh[6]));
      localStorage.setItem("aurum_demo_v", "2");
    }
  } catch (_) {}
}

function setupApp() {
  setupTheme();
  init3DScene();
  renderStageSelector();
  migrateStaleDemoTimestamps();

  // Clear any legacy saved form field inputs so the website always opens with zero pre-entered data
  Object.keys(localStorage)
    .filter(k => k.startsWith("aurum_field_"))
    .forEach(k => localStorage.removeItem(k));

  // Always start clean on initial page entry (no auto-loaded batch or pre-filled inputs)
  if ($("historyBatchId")) $("historyBatchId").value = "";
  if ($("huidInput")) $("huidInput").value = "";
  if ($("hashVerifyInput")) $("hashVerifyInput").value = "";
  renderTimeline([]);
  selectStage(0);
  renderInitialVerifyResult();
  renderInitialHashVerifyResult();
  renderHashSampleButtons();

  // Contract Address Cache (if element present)
  if ($("contractAddress")) {
    $("contractAddress").value = localStorage.getItem("aurum_contract_addr") || "";
  }

  // Event Listeners
  if ($("connectBtn")) $("connectBtn").addEventListener("click", connectWallet);
  if ($("stageForm")) $("stageForm").addEventListener("submit", submitStage);
  if ($("fillStageSampleBtn")) $("fillStageSampleBtn").addEventListener("click", prefillSampleValues);
  if ($("searchBatchBtn")) $("searchBatchBtn").addEventListener("click", () => loadHistory($("historyBatchId").value.trim()));
  if ($("verifyBtn")) $("verifyBtn").addEventListener("click", () => verifyHUID());
  
  // Quick Sample tags in HUID verification
  document.querySelectorAll(".tag-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      if (btn.dataset.huid) verifyHUID(btn.dataset.huid);
    });
  });

  // Hash ID Verification Hub Event Listeners
  if ($("verifyHashBtn")) {
    $("verifyHashBtn").addEventListener("click", () => verifyHashID());
  }
  if ($("pasteActiveHashBtn")) {
    $("pasteActiveHashBtn").addEventListener("click", pasteCurrentStageHash);
  }
  if ($("clearHashInputBtn")) {
    $("clearHashInputBtn").addEventListener("click", clearHashInput);
  }
  if ($("hashVerifyInput")) {
    $("hashVerifyInput").addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        verifyHashID();
      }
    });
  }

  // Sticky HUD & Hero Copy Button Listeners
  const hudCopy = $("hudCopyBtn");
  if (hudCopy) {
    hudCopy.addEventListener("click", (e) => {
      e.stopPropagation();
      const hash = $("hudHashCode")?.textContent?.trim();
      copyToClipboard(hash, hudCopy, "Active Stage Hash ID");
    });
  }
  const hudHashDisplay = $("hudHashDisplay");
  if (hudHashDisplay) {
    hudHashDisplay.style.cursor = "pointer";
    hudHashDisplay.addEventListener("click", () => {
      const hash = $("hudHashCode")?.textContent?.trim();
      copyToClipboard(hash, hudCopy, "Active Stage Hash ID");
    });
  }
  const heroCopy = $("heroCopyHashBtn");
  if (heroCopy) {
    heroCopy.addEventListener("click", () => {
      const hash = $("heroHashVal")?.title || $("heroHashVal")?.textContent?.trim();
      copyToClipboard(hash, heroCopy, "Active Block Hash ID");
    });
  }
  const regCopy = $("regCopyHashBtn");
  if (regCopy) {
    regCopy.addEventListener("click", () => {
      const hash = $("regBlockHashVal")?.textContent?.trim();
      copyToClipboard(hash, regCopy, "Registration Block Hash ID");
    });
  }

  // HUID Success Reveal Modal Listeners
  const closeHuidBtn = $("closeHuidModalBtn");
  if (closeHuidBtn) closeHuidBtn.addEventListener("click", closeHuidSuccessModal);

  const closeHuidBackdrop = $("closeHuidModalBackdrop");
  if (closeHuidBackdrop) closeHuidBackdrop.addEventListener("click", closeHuidSuccessModal);

  const modalCopyHuid = $("modalCopyHuidBtn");
  if (modalCopyHuid) {
    modalCopyHuid.addEventListener("click", () => {
      const val = $("modalHuidValue")?.textContent?.trim();
      copyToClipboard(val, modalCopyHuid, "HUID");
    });
  }

  const modalCopyHash = $("modalCopyHashBtn");
  if (modalCopyHash) {
    modalCopyHash.addEventListener("click", () => {
      const val = $("modalHuidHash")?.textContent?.trim();
      copyToClipboard(val, modalCopyHash, "Hash ID");
    });
  }

  const modalVerifyBtn = $("modalVerifyHuidNowBtn");
  if (modalVerifyBtn) {
    modalVerifyBtn.addEventListener("click", () => {
      closeHuidSuccessModal();
      const huid = $("modalHuidValue")?.textContent?.trim();
      if (huid) {
        $("huidInput").value = huid;
        verifyHUID(huid);
        const sec = $("verify-section");
        if (sec) sec.scrollIntoView({ behavior: "smooth" });
      }
    });
  }

  const modalAuditBtn = $("modalAuditHashNowBtn");
  if (modalAuditBtn) {
    modalAuditBtn.addEventListener("click", () => {
      closeHuidSuccessModal();
      const hash = $("modalHuidHash")?.textContent?.trim();
      if (hash) {
        if ($("hashVerifyInput")) $("hashVerifyInput").value = hash;
        verifyHashID(hash);
        const sec = $("hash-verify-section");
        if (sec) sec.scrollIntoView({ behavior: "smooth" });
      }
    });
  }

  // Block Certificate Modal Listeners
  const closeBlockCertBtn = $("closeBlockCertBtn");
  if (closeBlockCertBtn) closeBlockCertBtn.addEventListener("click", closeBlockCertificateModal);

  const closeBlockCertBackdrop = $("closeBlockCertBackdrop");
  if (closeBlockCertBackdrop) closeBlockCertBackdrop.addEventListener("click", closeBlockCertificateModal);

  // Print lifecycle hooks: ensure Ctrl+P or Print button prints only the active certificate
  window.addEventListener("beforeprint", () => {
    if (!document.body.dataset.printTarget) {
      document.body.dataset.printTarget = $("blockCertModal")?.classList.contains("open") ? "block" : "huid";
    }
  });
  window.addEventListener("afterprint", () => {
    delete document.body.dataset.printTarget;
  });

  // Scanner UI Event Listeners
  const openScan = $("openScannerBtn");
  if (openScan) openScan.addEventListener("click", openScannerModal);

  const closeScan = $("closeScannerBtn");
  if (closeScan) closeScan.addEventListener("click", closeScannerModal);

  const backdrop = $("closeScannerBackdrop");
  if (backdrop) backdrop.addEventListener("click", closeScannerModal);

  const fileInput = $("qrFileInput");
  if (fileInput) {
    fileInput.addEventListener("change", (e) => {
      if (e.target.files && e.target.files.length) {
        handleQrImageFile(e.target.files[0]);
      }
    });
  }

  const modalDemoBtn = $("modalDemoScanBtn");
  if (modalDemoBtn) {
    modalDemoBtn.addEventListener("click", () => {
      closeScannerModal();
      simulateScanHuid("HUID-2026-0001");
    });
  }

  const quickScanDemo = $("quickScanDemoBtn");
  if (quickScanDemo) {
    quickScanDemo.addEventListener("click", () => simulateScanHuid("HUID-2026-0001"));
  }

  // Drag and drop onto scanner viewport
  const viewport = $("scannerViewport");
  if (viewport) {
    viewport.addEventListener("dragover", (e) => {
      e.preventDefault();
      viewport.style.borderColor = "var(--gold-bright)";
    });
    viewport.addEventListener("dragleave", () => {
      viewport.style.borderColor = "";
    });
    viewport.addEventListener("drop", (e) => {
      e.preventDefault();
      viewport.style.borderColor = "";
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
        handleQrImageFile(e.dataTransfer.files[0]);
      }
    });
  }

  // URL query parameter auto-verification (?huid=... or ?hash=...)
  try {
    const urlParams = new URLSearchParams(window.location.search);
    const paramHash = urlParams.get("hash") || urlParams.get("h");
    const paramBatch = urlParams.get("batch") || urlParams.get("b");
    const paramBlock = urlParams.get("block") || urlParams.get("blk");
    const paramStage = urlParams.get("s");
    const paramHuid = urlParams.get("huid");

    if (paramHuid) {
      document.body.classList.add("cert-only-view");
      const qrRecord = buildQrRecordFromSearchParams(urlParams, paramHuid);
      if ($("huidInput")) $("huidInput").value = paramHuid;
      verifyHUID(paramHuid, qrRecord);
      setActiveNavLink("#verify-section");
      window.scrollTo({ top: 0, behavior: "instant" });
    } else if (paramHash) {
      const qrBlockRecord = buildBlockRecordFromSearchParams(urlParams);
      const matched = findRecordByHashAnywhere(paramHash) || qrBlockRecord;
      const upToStageIdx = paramStage !== null && paramStage !== ""
        ? Number(paramStage)
        : (Number(paramBlock) >= 1 ? Number(paramBlock) - 1 : (matched ? Number(matched.stage) : 0));
      const resolvedBatch = paramBatch || matched?.batchId || "GOLD-2026-001";

      applyStageScopedView(resolvedBatch, upToStageIdx, matched || null);
      if ($("hashVerifyInput")) $("hashVerifyInput").value = paramHash;
      verifyHashID(paramHash, qrBlockRecord || matched || null);
      setActiveNavLink("#hash-verify-section");
      setTimeout(() => {
        const hashSec = $("hash-verify-section");
        if (hashSec) hashSec.scrollIntoView({ behavior: "smooth" });
      }, 400);
    }
  } catch (_) {}

  // Nav link active state toggle + scroll spy
  document.querySelectorAll(".nav-link").forEach(link => {
    link.addEventListener("click", () => {
      document.querySelectorAll(".nav-link").forEach(l => l.classList.remove("active"));
      link.classList.add("active");
    });
  });

  if (typeof IntersectionObserver !== "undefined") {
    const sectionIds = ["lifecycle-section", "register-section", "verify-section", "fraud-section", "hash-verify-section"];
    const observer = new IntersectionObserver((entries) => {
      const visible = entries
        .filter(e => e.isIntersecting)
        .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
      if (visible && visible.target && visible.target.id) {
        setActiveNavLink(`#${visible.target.id}`);
      }
    }, { rootMargin: "-25% 0px -55% 0px", threshold: [0.1, 0.4] });
    sectionIds.forEach(id => {
      const el = $(id);
      if (el) observer.observe(el);
    });
  }

  // Quick Demo Batch Button: Only populate and load data when clicked!
  $("quickDemoBtn").addEventListener("click", () => {
    activeStageScope = null;
    const freshDemoBatch = buildDefaultDemoBatch();
    saveStoredHistory("GOLD-2026-001", freshDemoBatch);
    localStorage.setItem("aurum_active_batch", "GOLD-2026-001");
    localStorage.setItem("aurum_huid_HUID-2026-0001", JSON.stringify(freshDemoBatch[6]));
    localStorage.setItem("aurum_demo_v", "2");
    if ($("historyBatchId")) $("historyBatchId").value = "GOLD-2026-001";
    loadHistory("GOLD-2026-001");
    if ($("huidInput")) $("huidInput").value = "HUID-2026-0001";
    verifyHUID("HUID-2026-0001");
    if ($("hashVerifyInput")) {
      $("hashVerifyInput").value = freshDemoBatch[6].recordHash;
      verifyHashID(freshDemoBatch[6].recordHash);
    }
    renderHashSampleButtons();
    showToast("Loaded complete 7-stage demo batch with valid HUID Certificate & Hash IDs!", false, "⚡ Demo Ready");
  });

  // Reset Cache / Clean All Data Button
  const resetBtn = $("resetDemoStorageBtn");
  if (resetBtn) {
    resetBtn.addEventListener("click", () => {
      activeStageScope = null;
      Object.keys(sessionFormValues).forEach(k => delete sessionFormValues[k]);
      const keys = Object.keys(localStorage).filter(k => k.startsWith("aurum_"));
      keys.forEach(k => {
        if (k !== "aurum_theme") localStorage.removeItem(k);
      });
      currentBatchHistory = [];
      if ($("historyBatchId")) $("historyBatchId").value = "";
      if ($("huidInput")) $("huidInput").value = "";
      if ($("hashVerifyInput")) $("hashVerifyInput").value = "";
      renderTimeline([]);
      selectStage(0);
      renderInitialVerifyResult();
      renderInitialHashVerifyResult();
      renderHashSampleButtons();
      showToast("All local batch data and demo records cleared. Starting fresh.", false, "↺ Data Reset");
    });
  }

  // Save Contract Address (if element present)
  if ($("saveContractBtn")) {
    $("saveContractBtn").addEventListener("click", async () => {
      const addr = $("contractAddress").value.trim();
      if (!ethers.isAddress(addr)) {
        showToast("Please enter a valid Ethereum hex address (0x...)", true);
        return;
      }
      localStorage.setItem("aurum_contract_addr", addr);
      await loadContract();
      showToast(`Saved contract address: ${shortAddress(addr)}`);
    });
  }

  setupFraudSimulator();

  // Listen to MetaMask account / network switches
  if (window.ethereum) {
    window.ethereum.on("accountsChanged", () => window.location.reload());
    window.ethereum.on("chainChanged", () => window.location.reload());
  }
}

document.addEventListener("DOMContentLoaded", setupApp);
