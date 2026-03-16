/* ═══════════════════════════════════════════════════════════════
   FraudShield v2 — app.js
   Handles: login, role-based nav, all CRUD pages, investigations
═══════════════════════════════════════════════════════════════ */

// ── State ─────────────────────────────────────────────────────
let currentUser = null;

const cache = {
  transactions: [],
  customers: [],
  accounts: [],
  investigations: [],
  merchants: [],
};

// Nav items per role
const NAV_CONFIG = {
  admin: [
    { page: "dashboard", label: "Dashboard", icon: "grid" },
    { page: "transactions", label: "Transactions", icon: "arrows" },
    { page: "customers", label: "Customers", icon: "users" },
    { page: "accounts", label: "Accounts", icon: "bank" },
    { page: "history", label: "History", icon: "clock" },
    { page: "fraud", label: "Fraud Logs", icon: "alert" },
    { page: "investigations", label: "Investigations", icon: "search" },
    { page: "merchants", label: "Merchants", icon: "store" },
  ],
  investigator: [
    { page: "dashboard", label: "Dashboard", icon: "grid" },
    { page: "fraud", label: "Fraud Logs", icon: "alert" },
    { page: "investigations", label: "Investigations", icon: "search" },
  ],
  customer: [
    { page: "dashboard", label: "Dashboard", icon: "grid" },
    { page: "accounts", label: "My Accounts", icon: "bank" },
    { page: "transactions", label: "My Transactions", icon: "arrows" },
    { page: "history", label: "History", icon: "clock" },
    { page: "alerts", label: "Fraud Alerts", icon: "alert" },
  ],
};

const ICONS = {
  grid: `<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/>`,
  arrows: `<path d="M7 16V4m0 0L3 8m4-4l4 4M17 8v12m0 0l4-4m-4 4l-4-4"/>`,
  users: `<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>`,
  bank: `<rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/>`,
  clock: `<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>`,
  alert: `<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>`,
  search: `<circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/>`,
  store: `<path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9,22 9,12 15,12 15,22"/>`,
};

/* ════════════════════════════════════════════════════════
   BOOT
════════════════════════════════════════════════════════ */
document.addEventListener("DOMContentLoaded", () => {
  setTopbarDate();
  // Try to restore session
  api("/auth/me")
    .then((u) => {
      currentUser = u;
      bootApp();
    })
    .catch(() => showLogin());

  document.getElementById("login-username").addEventListener("keydown", (e) => {
    if (e.key === "Enter") document.getElementById("login-password").focus();
  });
  document.getElementById("login-password").addEventListener("keydown", (e) => {
    if (e.key === "Enter") doLogin();
  });
});

function showLogin() {
  document.getElementById("login-screen").classList.remove("hidden");
  document.getElementById("app-shell").classList.add("hidden");
}

function bootApp() {
  document.getElementById("login-screen").classList.add("hidden");
  document.getElementById("app-shell").classList.remove("hidden");
  buildNav();
  document.getElementById("sf-username").textContent = currentUser.username;
  document.getElementById("sf-role").textContent =
    currentUser.role.toUpperCase();

  // Show Add Account button only for admin
  const addAccBtn = document.getElementById("add-account-btn");
  if (addAccBtn)
    addAccBtn.style.display =
      currentUser.role === "admin" ? "inline-flex" : "none";

  initFilterButtons();
  loadDashboard();
}

/* ════════════════════════════════════════════════════════
   AUTH
════════════════════════════════════════════════════════ */
async function doLogin() {
  const username = document.getElementById("login-username").value.trim();
  const password = document.getElementById("login-password").value.trim();
  const errEl = document.getElementById("login-error");
  errEl.textContent = "";
  try {
    const res = await api("/auth/login", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    });
    currentUser = {
      username: res.username,
      role: res.role,
      customer_id: res.customer_id,
    };
    bootApp();
  } catch (e) {
    errEl.textContent = e.message || "Login failed";
  }
}

async function doLogout() {
  await api("/auth/logout", { method: "POST" }).catch(() => {});
  currentUser = null;

  // Clear login fields for a clean re-login
  document.getElementById("login-username").value = "";
  document.getElementById("login-password").value = "";
  document.getElementById("login-error").textContent = "";

  // Reset nav so stale role nav does not flash on next login
  document.getElementById("sidebar-nav").innerHTML = "";

  showLogin();
}

/* ════════════════════════════════════════════════════════
   NAV
════════════════════════════════════════════════════════ */
function buildNav() {
  const nav = document.getElementById("sidebar-nav");
  const items = NAV_CONFIG[currentUser.role] || [];
  nav.innerHTML = items
    .map(
      (item) => `
    <a class="nav-item" data-page="${item.page}" href="#">
      <svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        ${ICONS[item.icon] || ""}
      </svg>
      ${item.label}
    </a>`,
    )
    .join("");

  nav.querySelectorAll(".nav-item").forEach((link) => {
    link.addEventListener("click", (e) => {
      e.preventDefault();
      switchPage(link.dataset.page);
      document.getElementById("sidebar").classList.remove("open");
    });
  });

  document.getElementById("menuBtn").addEventListener("click", () => {
    document.getElementById("sidebar").classList.toggle("open");
  });
}

function switchPage(page) {
  document
    .querySelectorAll(".nav-item")
    .forEach((l) => l.classList.remove("active"));
  document
    .querySelector(`.nav-item[data-page="${page}"]`)
    ?.classList.add("active");
  document
    .querySelectorAll(".page")
    .forEach((p) => p.classList.remove("active"));
  document.getElementById(`page-${page}`)?.classList.add("active");

  const titles = {
    dashboard: "Dashboard",
    transactions: "Transactions",
    customers: "Customers",
    accounts: "Accounts",
    history: "History",
    fraud: "Fraud Logs",
    investigations: "Investigations",
    merchants: "Blocked Merchants",
    alerts: "Fraud Alerts",
  };
  document.getElementById("pageTitle").textContent = titles[page] || page;

  const loaders = {
    dashboard: loadDashboard,
    transactions: loadTransactions,
    customers: loadCustomers,
    accounts: loadAccounts,
    history: loadHistory,
    fraud: loadFraudLogs,
    investigations: loadInvestigations,
    merchants: loadMerchants,
    alerts: loadAlerts,
  };
  loaders[page]?.();
}

/* ════════════════════════════════════════════════════════
   FILTER BUTTONS
════════════════════════════════════════════════════════ */
function initFilterButtons() {
  document.querySelectorAll("#page-transactions .filter-btn").forEach((btn) =>
    btn.addEventListener("click", () => {
      setActiveFilter("#page-transactions .filter-btn", btn);
      renderTransactions(cache.transactions, btn.dataset.filter);
    }),
  );
  document.querySelectorAll("#page-accounts .filter-btn").forEach((btn) =>
    btn.addEventListener("click", () => {
      setActiveFilter("#page-accounts .filter-btn", btn);
      renderAccounts(cache.accounts, btn.dataset.filter);
    }),
  );
  document.querySelectorAll("#page-investigations .filter-btn").forEach((btn) =>
    btn.addEventListener("click", () => {
      setActiveFilter("#page-investigations .filter-btn", btn);
      renderInvestigations(cache.investigations, btn.dataset.filter);
    }),
  );
}

function setActiveFilter(sel, btn) {
  document.querySelectorAll(sel).forEach((b) => b.classList.remove("active"));
  btn.classList.add("active");
}

function activeFilter(sel) {
  return document.querySelector(`${sel}.active`)?.dataset.filter || "ALL";
}

/* ════════════════════════════════════════════════════════
   API HELPER
════════════════════════════════════════════════════════ */
async function api(path, options = {}) {
  const res = await fetch(path, {
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

/* ════════════════════════════════════════════════════════
   DASHBOARD
════════════════════════════════════════════════════════ */
async function loadDashboard() {
  try {
    const txns = await api("/transactions");
    document.getElementById("stat-total").textContent = txns.length;
    document.getElementById("stat-flagged").textContent = txns.filter(
      (t) => t.status === "FLAGGED",
    ).length;
    document.getElementById("stat-failed").textContent = txns.filter(
      (t) => t.status === "FAILED",
    ).length;

    const accounts = await api("/accounts");
    document.getElementById("stat-accounts").textContent = accounts.filter(
      (a) => a.status === "ACTIVE",
    ).length;

    const flagged = txns.filter((t) => t.status === "FLAGGED").slice(0, 5);
    document.getElementById("dash-flagged-table").innerHTML = flagged.length
      ? buildTxnTable(flagged, true)
      : emptyState("No flagged transactions");

    if (currentUser.role !== "customer") {
      const invs = await api("/investigations?status=PENDING");
      const invEl = document.getElementById("dash-investigations");
      invEl.innerHTML = invs.length
        ? invs
            .slice(0, 6)
            .map(
              (inv) => `
            <div class="inv-mini-item">
              <div class="inv-mini-dot" style="background:var(--amber)"></div>
              <div class="inv-mini-body">
                <div class="inv-mini-title">TXN #${inv.transaction_id} — ₹${money(inv.amount)}</div>
                <div class="inv-mini-sub">${inv.investigator_name || "Unassigned"} · ${badge("PENDING")}</div>
              </div>
            </div>`,
            )
            .join("")
        : emptyState("No pending investigations");
    } else {
      document.getElementById("dash-investigations").innerHTML = emptyState(
        "Investigations visible to staff only",
      );
    }
  } catch (e) {
    showToast("Dashboard error: " + e.message, "error");
  }
}

/* ════════════════════════════════════════════════════════
   TRANSACTIONS
════════════════════════════════════════════════════════ */
async function loadTransactions() {
  document.getElementById("transactions-table").innerHTML = spinner();
  try {
    cache.transactions = await api("/transactions");
    renderTransactions(
      cache.transactions,
      activeFilter("#page-transactions .filter-btn"),
    );
  } catch (e) {
    document.getElementById("transactions-table").innerHTML = errState(
      e.message,
    );
  }
}

function renderTransactions(data, filter = "ALL") {
  const rows =
    filter === "ALL" ? data : data.filter((t) => t.status === filter);
  document.getElementById("transactions-table").innerHTML = rows.length
    ? buildTxnTable(rows)
    : emptyState("No transactions found");
}

function buildTxnTable(rows, compact = false) {
  const isAdmin = currentUser?.role !== "customer";
  const headers = compact
    ? ["ID", "Account", "Type", "Amount", "Merchant", "Status"]
    : [
        "ID",
        "Account",
        "Type",
        "Amount",
        "Merchant",
        "Location",
        "Date",
        "Status",
        "Actions",
      ];

  const body = rows
    .map(
      (t) => `
    <tr>
      <td class="td-mono">#${t.transaction_id}</td>
      <td class="td-mono">${t.account_number || t.account_id}</td>
      <td>${typeBadge(t.transaction_type)}</td>
      <td class="td-amount">₹${money(t.amount)}</td>
      <td>${t.merchant_name || dim("—")}</td>
      ${compact ? "" : `<td style="font-size:12px;color:var(--text-muted)">${t.location || "—"}</td>`}
      ${compact ? "" : `<td style="font-size:12px;color:var(--text-muted)">${fmtDate(t.transaction_date)}</td>`}
      <td>${badge(t.status)}</td>
      ${
        compact
          ? ""
          : `
        <td><div class="td-actions">
          ${
            t.status === "FLAGGED" && isAdmin
              ? `<button class="btn btn-sm btn-edit" onclick="openInvestigationModal(${t.transaction_id})">Investigate</button>`
              : ""
          }
        </div></td>`
      }
    </tr>`,
    )
    .join("");

  return `<table><thead><tr>${headers.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${body}</tbody></table>`;
}

function openNewTransactionModal() {
  [
    "txn-account-id",
    "txn-amount",
    "txn-merchant",
    "txn-location",
    "txn-desc",
  ].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.value = "";
  });
  document.getElementById("txn-type").value = "DEBIT";
  openModal("modal-transaction");
}

async function submitTransaction() {
  const account_id = parseInt(document.getElementById("txn-account-id").value);
  const transaction_type = document.getElementById("txn-type").value;
  const amount = parseFloat(document.getElementById("txn-amount").value);
  const merchant_name =
    document.getElementById("txn-merchant").value.trim() || null;
  const location = document.getElementById("txn-location").value.trim() || null;
  const description = document.getElementById("txn-desc").value.trim() || null;

  if (!account_id || !amount || amount <= 0) {
    showToast("Account ID and a valid Amount are required", "error");
    return;
  }
  try {
    const res = await api("/transactions", {
      method: "POST",
      body: JSON.stringify({
        account_id,
        transaction_type,
        amount,
        merchant_name,
        location,
        description,
      }),
    });
    closeAllModals();
    const cfg = {
      NORMAL: { cls: "success", icon: "✓", title: "Transaction Approved" },
      FLAGGED: { cls: "warning", icon: "⚠", title: "Transaction Flagged" },
      FAILED: { cls: "error", icon: "✕", title: "Transaction Failed" },
    }[res.status] || { cls: "success", icon: "✓", title: "Done" };

    document.getElementById("txn-result-body").innerHTML = `
      <div class="txn-result">
        <div class="txn-result-icon ${cfg.cls}">${cfg.icon}</div>
        <div class="txn-result-title">${cfg.title}</div>
        <div class="txn-result-msg">${res.message}</div>
        <div class="txn-result-id">ID: #${res.transaction_id} · ${res.status}</div>
      </div>`;
    openModal("modal-txn-result");
    if (
      document.getElementById("page-transactions").classList.contains("active")
    )
      loadTransactions();
    if (document.getElementById("page-dashboard").classList.contains("active"))
      loadDashboard();
  } catch (e) {
    showToast("Error: " + e.message, "error");
  }
}

/* ════════════════════════════════════════════════════════
   CUSTOMERS
════════════════════════════════════════════════════════ */
async function loadCustomers() {
  document.getElementById("customers-table").innerHTML = spinner();
  try {
    cache.customers = await api("/customers");
    renderCustomersTable(cache.customers);
  } catch (e) {
    document.getElementById("customers-table").innerHTML = errState(e.message);
  }
}

function filterCustomers() {
  const q = document.getElementById("customer-search").value.toLowerCase();
  renderCustomersTable(
    cache.customers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) || c.email.toLowerCase().includes(q),
    ),
  );
}

function renderCustomersTable(rows) {
  const isAdmin = currentUser?.role === "admin";
  if (!rows.length) {
    document.getElementById("customers-table").innerHTML =
      emptyState("No customers found");
    return;
  }
  const body = rows
    .map(
      (c) => `
    <tr>
      <td class="td-mono">#${c.customer_id}</td>
      <td><strong>${c.name}</strong></td>
      <td style="color:var(--text-muted);font-size:12px">${c.email}</td>
      <td>
        <div class="phone-list">${
          c.phone_numbers
            ? c.phone_numbers
                .split(", ")
                .map((p) => `<span class="phone-pill">${p}</span>`)
                .join("")
            : dim("—")
        }
        </div>
      </td>
      <td class="td-mono">${c.account_count ?? "—"}</td>
      <td>${c.city || "—"}</td>
      <td>${c.state || "—"}</td>
      <td style="font-size:12px;color:var(--text-muted)">${fmtDate(c.created_at)}</td>
      <td>
        <div class="td-actions">
          <button class="btn btn-sm" style="background:var(--blue-dim);color:var(--blue);border:1px solid rgba(77,158,255,.2)"
                  onclick="viewCustomerHistory(${c.customer_id},'${esc(c.name)}')">History</button>
          ${
            isAdmin
              ? `
            <button class="btn btn-sm btn-edit" onclick="openCustomerModal(${c.customer_id})">Edit</button>
            <button class="btn btn-sm btn-delete" onclick="deleteCustomer(${c.customer_id})">Delete</button>
          `
              : ""
          }
        </div>
      </td>
    </tr>`,
    )
    .join("");

  document.getElementById("customers-table").innerHTML = `
    <table>
      <thead><tr>
        <th>ID</th><th>Name</th><th>Email</th><th>Phone Numbers</th>
        <th>Accounts</th><th>City</th><th>State</th><th>Joined</th><th>Actions</th>
      </tr></thead>
      <tbody>${body}</tbody>
    </table>`;
}

async function viewCustomerHistory(cid, name) {
  switchPage("history");
  // highlight the account list after loading
  setTimeout(() => {
    const items = document.querySelectorAll(".history-acc-item");
    items.forEach((i) => {
      if (parseInt(i.dataset.cid) === cid) i.click();
    });
  }, 600);
}

async function openCustomerModal(id = null) {
  [
    "cust-name",
    "cust-email",
    "cust-street",
    "cust-city",
    "cust-state",
    "cust-phones",
  ].forEach((f) => (document.getElementById(f).value = ""));
  document.getElementById("cust-id").value = "";
  document.getElementById("customer-modal-title").textContent = id
    ? "Edit Customer"
    : "Add Customer";
  if (id) {
    try {
      const c = await api(`/customers/${id}`);
      document.getElementById("cust-id").value = c.customer_id;
      document.getElementById("cust-name").value = c.name;
      document.getElementById("cust-email").value = c.email;
      document.getElementById("cust-street").value = c.street || "";
      document.getElementById("cust-city").value = c.city || "";
      document.getElementById("cust-state").value = c.state || "";
      document.getElementById("cust-phones").value = (
        c.phone_numbers || ""
      ).replace(/, /g, "\n");
    } catch (e) {
      showToast("Could not load customer", "error");
      return;
    }
  }
  openModal("modal-customer");
}

async function submitCustomer() {
  const id = document.getElementById("cust-id").value;
  const phones = document
    .getElementById("cust-phones")
    .value.split("\n")
    .map((p) => p.trim())
    .filter(Boolean);
  const body = {
    name: document.getElementById("cust-name").value.trim(),
    email: document.getElementById("cust-email").value.trim(),
    street: document.getElementById("cust-street").value.trim(),
    city: document.getElementById("cust-city").value.trim(),
    state: document.getElementById("cust-state").value.trim(),
    phones,
  };
  if (!body.name || !body.email) {
    showToast("Name and Email required", "error");
    return;
  }
  try {
    if (id) {
      await api(`/customers/${id}`, {
        method: "PUT",
        body: JSON.stringify(body),
      });
      showToast("Customer updated", "success");
    } else {
      await api("/customers", { method: "POST", body: JSON.stringify(body) });
      showToast("Customer created", "success");
    }
    closeAllModals();
    loadCustomers();
  } catch (e) {
    showToast("Error: " + e.message, "error");
  }
}

async function deleteCustomer(id) {
  if (!confirm("Delete this customer and all associated data?")) return;
  try {
    await api(`/customers/${id}`, { method: "DELETE" });
    showToast("Customer deleted", "success");
    loadCustomers();
  } catch (e) {
    showToast("Error: " + e.message, "error");
  }
}

/* ════════════════════════════════════════════════════════
   ACCOUNTS
════════════════════════════════════════════════════════ */
async function loadAccounts() {
  document.getElementById("accounts-table").innerHTML = spinner();
  try {
    cache.accounts = await api("/accounts");
    renderAccounts(cache.accounts, activeFilter("#page-accounts .filter-btn"));
  } catch (e) {
    document.getElementById("accounts-table").innerHTML = errState(e.message);
  }
}

function renderAccounts(data, filter = "ALL") {
  const isAdmin = currentUser?.role === "admin";
  const rows =
    filter === "ALL" ? data : data.filter((a) => a.status === filter);
  if (!rows.length) {
    document.getElementById("accounts-table").innerHTML =
      emptyState("No accounts found");
    return;
  }
  const body = rows
    .map(
      (a) => `
    <tr>
      <td class="td-mono">#${a.account_id}</td>
      <td class="td-mono">${a.account_number}</td>
      <td><strong>${a.customer_name || "—"}</strong></td>
      <td style="font-size:11.5px;color:var(--text-muted)">${a.account_type}</td>
      <td class="td-amount">₹${money(a.balance)}</td>
      <td>${badge(a.status)}</td>
      <td>
        <div class="td-actions">
          <button class="btn btn-sm" style="background:var(--blue-dim);color:var(--blue);border:1px solid rgba(77,158,255,.2)"
                  onclick="loadAccountHistory(${a.account_id},'${esc(a.account_number)}')">History</button>
          ${
            isAdmin && a.status === "BLOCKED"
              ? `<button class="btn btn-sm btn-unblock" onclick="unblockAccount(${a.account_id})">Unblock</button>`
              : ""
          }
        </div>
      </td>
    </tr>`,
    )
    .join("");

  document.getElementById("accounts-table").innerHTML = `
    <table>
      <thead><tr>
        <th>ID</th><th>Account #</th><th>Customer</th>
        <th>Type</th><th>Balance</th><th>Status</th><th>Actions</th>
      </tr></thead>
      <tbody>${body}</tbody>
    </table>`;
}

async function unblockAccount(id) {
  if (!confirm("Reactivate this blocked account?")) return;
  try {
    await api(`/accounts/${id}/unblock`, { method: "PUT" });
    showToast("Account reactivated", "success");
    loadAccounts();
  } catch (e) {
    showToast("Error: " + e.message, "error");
  }
}

async function openAccountModal() {
  document.getElementById("acc-number").value = "";
  document.getElementById("acc-balance").value = "";
  // populate customer dropdown
  const select = document.getElementById("acc-customer-select");
  select.innerHTML = '<option value="">— select customer —</option>';
  try {
    const customers = await api("/customers");
    customers.forEach((c) => {
      const opt = document.createElement("option");
      opt.value = c.customer_id;
      opt.textContent = `#${c.customer_id} — ${c.name}`;
      select.appendChild(opt);
    });
  } catch (e) {
    /* ignore */
  }
  openModal("modal-account");
}

async function submitAccount() {
  const cid = parseInt(document.getElementById("acc-customer-select").value);
  const body = {
    customer_id: cid,
    account_number: document.getElementById("acc-number").value.trim(),
    balance: parseFloat(document.getElementById("acc-balance").value) || 0,
    account_type: document.getElementById("acc-type").value,
  };
  if (!cid || !body.account_number) {
    showToast("Customer and Account Number are required", "error");
    return;
  }
  try {
    await api("/accounts", { method: "POST", body: JSON.stringify(body) });
    showToast("Account created", "success");
    closeAllModals();
    loadAccounts();
  } catch (e) {
    showToast("Error: " + e.message, "error");
  }
}

/* ════════════════════════════════════════════════════════
   HISTORY PAGE
════════════════════════════════════════════════════════ */
async function loadHistory() {
  document.getElementById("history-account-list").innerHTML = spinner();
  document.getElementById("history-txn-table").innerHTML =
    '<div class="empty-state"><p>← Select an account</p></div>';
  document.getElementById("history-panel-title").textContent =
    "Select an account";
  try {
    const accounts = await api("/accounts");
    if (!accounts.length) {
      document.getElementById("history-account-list").innerHTML =
        emptyState("No accounts");
      return;
    }
    document.getElementById("history-account-list").innerHTML = accounts
      .map(
        (a) => `
      <div class="history-acc-item" data-id="${a.account_id}" data-cid="${a.customer_id}"
           onclick="loadAccountHistory(${a.account_id},'${esc(a.account_number)}', this)">
        <div class="history-acc-number">${a.account_number}</div>
        <div class="history-acc-name">${a.customer_name || ""}</div>
        <div class="history-acc-bal">₹${money(a.balance)} · ${badge(a.status)}</div>
      </div>`,
      )
      .join("");
  } catch (e) {
    document.getElementById("history-account-list").innerHTML = errState(
      e.message,
    );
  }
}

async function loadAccountHistory(aid, label, el) {
  // Highlight selected
  document
    .querySelectorAll(".history-acc-item")
    .forEach((i) => i.classList.remove("selected"));
  if (el) el.classList.add("selected");

  document.getElementById("history-panel-title").textContent =
    `Transactions — ${label}`;
  document.getElementById("history-txn-table").innerHTML = spinner();
  try {
    const rows = await api(`/api/account-history/${aid}`);
    if (!rows.length) {
      document.getElementById("history-txn-table").innerHTML = emptyState(
        "No transactions for this account",
      );
      return;
    }
    const body = rows
      .map(
        (t) => `
      <tr>
        <td class="td-mono">#${t.transaction_id}</td>
        <td>${typeBadge(t.transaction_type)}</td>
        <td class="td-amount">₹${money(t.amount)}</td>
        <td>${t.merchant_name || "—"}</td>
        <td>${t.location || "—"}</td>
        <td>${badge(t.status)}</td>
        <td style="font-size:12px;color:var(--text-muted)">${fmtDate(t.transaction_date)}</td>
        <td><div class="fraud-reason" style="max-width:220px">${t.fraud_reason || ""}</div></td>
      </tr>`,
      )
      .join("");
    document.getElementById("history-txn-table").innerHTML = `
      <table>
        <thead><tr>
          <th>ID</th><th>Type</th><th>Amount</th><th>Merchant</th>
          <th>Location</th><th>Status</th><th>Date</th><th>Fraud Reason</th>
        </tr></thead>
        <tbody>${body}</tbody>
      </table>`;
  } catch (e) {
    document.getElementById("history-txn-table").innerHTML = errState(
      e.message,
    );
  }
}

/* ════════════════════════════════════════════════════════
   FRAUD LOGS
════════════════════════════════════════════════════════ */
async function loadFraudLogs() {
  document.getElementById("fraud-table").innerHTML = spinner();
  try {
    const data = await api("/views/flagged-transactions");
    if (!data.length) {
      document.getElementById("fraud-table").innerHTML = emptyState(
        "No flagged transactions",
      );
      return;
    }
    const isStaff = ["admin", "investigator"].includes(currentUser?.role);
    const body = data
      .map(
        (r) => `
      <tr>
        <td class="td-mono">#${r.transaction_id}</td>
        <td><strong>${r.customer_name}</strong></td>
        <td class="td-mono">${r.account_number}</td>
        <td>${typeBadge(r.transaction_type)}</td>
        <td class="td-amount">₹${money(r.amount)}</td>
        <td>${r.merchant_name || "—"}</td>
        <td>${r.location || "—"}</td>
        <td style="font-size:12px;color:var(--text-muted)">${fmtDate(r.transaction_date)}</td>
        <td><div class="fraud-reason">${r.fraud_reason || "—"}</div></td>
        ${
          isStaff
            ? `<td>
          <button class="btn btn-sm btn-edit" onclick="openInvestigationModal(${r.transaction_id})">Investigate</button>
        </td>`
            : ""
        }
      </tr>`,
      )
      .join("");
    document.getElementById("fraud-table").innerHTML = `
      <table>
        <thead><tr>
          <th>TXN</th><th>Customer</th><th>Account</th><th>Type</th>
          <th>Amount</th><th>Merchant</th><th>Location</th><th>Date</th>
          <th>Fraud Reason</th>${isStaff ? "<th>Action</th>" : ""}
        </tr></thead>
        <tbody>${body}</tbody>
      </table>`;
  } catch (e) {
    document.getElementById("fraud-table").innerHTML = errState(e.message);
  }
}

/* ════════════════════════════════════════════════════════
   FRAUD ALERTS (customer)
════════════════════════════════════════════════════════ */
async function loadAlerts() {
  document.getElementById("alerts-table").innerHTML = spinner();
  try {
    const data = await api("/my-fraud-alerts");
    if (!data.length) {
      document.getElementById("alerts-table").innerHTML = emptyState(
        "No fraud alerts on your accounts 🎉",
      );
      return;
    }
    const body = data
      .map(
        (r) => `
      <tr>
        <td class="td-mono">#${r.transaction_id}</td>
        <td class="td-mono">${r.account_number}</td>
        <td>${typeBadge(r.transaction_type)}</td>
        <td class="td-amount">₹${money(r.amount)}</td>
        <td>${r.merchant_name || "—"}</td>
        <td>${r.location || "—"}</td>
        <td style="font-size:12px;color:var(--text-muted)">${fmtDate(r.transaction_date)}</td>
        <td><div class="fraud-reason">${r.fraud_reason || "—"}</div></td>
      </tr>`,
      )
      .join("");
    document.getElementById("alerts-table").innerHTML = `
      <table>
        <thead><tr>
          <th>TXN</th><th>Account</th><th>Type</th><th>Amount</th>
          <th>Merchant</th><th>Location</th><th>Date</th><th>Fraud Reason</th>
        </tr></thead>
        <tbody>${body}</tbody>
      </table>`;
  } catch (e) {
    document.getElementById("alerts-table").innerHTML = errState(e.message);
  }
}

/* ════════════════════════════════════════════════════════
   INVESTIGATIONS
════════════════════════════════════════════════════════ */
async function loadInvestigations() {
  document.getElementById("investigations-table").innerHTML = spinner();
  try {
    cache.investigations = await api("/investigations");
    renderInvestigations(
      cache.investigations,
      activeFilter("#page-investigations .filter-btn"),
    );
  } catch (e) {
    document.getElementById("investigations-table").innerHTML = errState(
      e.message,
    );
  }
}

function renderInvestigations(data, filter = "ALL") {
  const rows =
    filter === "ALL"
      ? data
      : data.filter((i) => i.investigation_status === filter);
  if (!rows.length) {
    document.getElementById("investigations-table").innerHTML = emptyState(
      "No investigations found",
    );
    return;
  }
  const body = rows
    .map(
      (inv) => `
    <tr>
      <td class="td-mono">#${inv.investigation_id}</td>
      <td class="td-mono">#${inv.transaction_id}</td>
      <td><strong>${inv.customer_name || "—"}</strong></td>
      <td class="td-amount">₹${money(inv.amount)}</td>
      <td><div class="fraud-reason">${inv.fraud_reason || "—"}</div></td>
      <td>${inv.investigator_name || dim("Unassigned")}</td>
      <td>${badge(inv.investigation_status)}</td>
      <td style="font-size:12px;color:var(--text-muted);max-width:180px">${inv.notes || "—"}</td>
      <td>
        <div class="td-actions">
          <button class="btn btn-sm btn-edit" onclick="openInvestigationModal(null,${inv.investigation_id})">Update</button>
          <button class="btn btn-sm btn-delete" onclick="deleteInvestigation(${inv.investigation_id})">Delete</button>
        </div>
      </td>
    </tr>`,
    )
    .join("");

  document.getElementById("investigations-table").innerHTML = `
    <table>
      <thead><tr>
        <th>INV</th><th>TXN</th><th>Customer</th><th>Amount</th>
        <th>Fraud Reason</th><th>Investigator</th><th>Status</th>
        <th>Notes</th><th>Actions</th>
      </tr></thead>
      <tbody>${body}</tbody>
    </table>`;
}

async function deleteInvestigation(id) {
  if (!confirm("Delete this investigation?")) return;
  try {
    await api(`/investigations/${id}`, { method: "DELETE" });
    showToast("Deleted", "success");
    loadInvestigations();
  } catch (e) {
    showToast("Error: " + e.message, "error");
  }
}

// ── Investigation Modal ────────────────────────────────────────
async function openInvestigationModal(txnId = null, invId = null) {
  // Reset
  document.getElementById("inv-id").value = "";
  document.getElementById("inv-txn-id").value = txnId || "";
  document.getElementById("inv-notes").value = "";
  document.getElementById("inv-status").value = "PENDING";

  const isEdit = !!invId;
  document.getElementById("inv-modal-title").textContent = isEdit
    ? "Update Investigation"
    : "Open Investigation";
  document.getElementById("inv-status-group").style.display = isEdit
    ? "block"
    : "none";
  document.getElementById("inv-log-selector-wrap").style.display = isEdit
    ? "none"
    : "block";
  document
    .getElementById("inv-txn-display")
    .classList.toggle("hidden", !txnId || isEdit);

  // Load investigator dropdown
  try {
    const invs = await api("/investigators");
    const sel = document.getElementById("inv-investigator-select");
    sel.innerHTML = '<option value="">— select —</option>';
    invs.forEach((i) => {
      const opt = document.createElement("option");
      opt.value = i.username;
      opt.textContent = i.username;
      sel.appendChild(opt);
    });
  } catch (e) {
    /* ignore */
  }

  if (isEdit) {
    // Load existing investigation
    try {
      const inv = await api(`/investigations/${invId}`);
      document.getElementById("inv-id").value = inv.investigation_id;
      document.getElementById("inv-txn-id").value = inv.transaction_id;
      document.getElementById("inv-notes").value = inv.notes || "";
      document.getElementById("inv-status").value = inv.investigation_status;
      document.getElementById("inv-investigator-select").value =
        inv.investigator_name || "";
      // Show TXN info
      const disp = document.getElementById("inv-txn-display");
      disp.classList.remove("hidden");
      disp.innerHTML = `
        <div class="inv-txn-info">
          <span>TXN #${inv.transaction_id}</span>
          <span>₹${money(inv.amount)}</span>
          <span>${inv.customer_name}</span>
          <span class="fraud-reason">${inv.fraud_reason || ""}</span>
        </div>`;
      document.getElementById("inv-log-selector-wrap").style.display = "none";
    } catch (e) {
      showToast("Could not load investigation", "error");
      return;
    }
  } else if (txnId) {
    // Pre-selected from fraud log row
    document.getElementById("inv-log-selector-wrap").style.display = "none";
    const disp = document.getElementById("inv-txn-display");
    disp.classList.remove("hidden");
    disp.innerHTML = `<div class="inv-txn-info"><span>TXN #${txnId} selected</span></div>`;
  } else {
    // Show unassigned fraud logs picker
    const logList = document.getElementById("inv-log-list");
    logList.innerHTML = spinner();
    try {
      const logs = await api("/fraud-logs/unassigned");
      if (!logs.length) {
        logList.innerHTML =
          '<div class="empty-state" style="padding:20px"><p>No unassigned fraud logs</p></div>';
      } else {
        logList.innerHTML = logs
          .map(
            (l) => `
          <label class="fraud-log-option">
            <input type="radio" name="fraud_log" value="${l.transaction_id}"
                   onchange="onFraudLogSelect(${l.transaction_id})"/>
            <div class="flo-body">
              <div class="flo-header">
                TXN #${l.transaction_id} · <strong>${l.customer_name}</strong> ·
                ${typeBadge(l.transaction_type)} · <span class="td-amount">₹${money(l.amount)}</span>
              </div>
              <div class="flo-reason">${l.reason}</div>
              <div class="flo-meta">${l.account_number} · ${fmtDate(l.created_at)}</div>
            </div>
          </label>`,
          )
          .join("");
      }
    } catch (e) {
      logList.innerHTML = errState(e.message);
    }
  }

  openModal("modal-investigation");
}

function onFraudLogSelect(txnId) {
  document.getElementById("inv-txn-id").value = txnId;
}

async function submitInvestigation() {
  const id = document.getElementById("inv-id").value;
  const txn_id = parseInt(document.getElementById("inv-txn-id").value);
  const body = {
    transaction_id: txn_id,
    investigator_name:
      document.getElementById("inv-investigator-select").value || null,
    notes: document.getElementById("inv-notes").value.trim(),
    investigation_status: document.getElementById("inv-status").value,
  };
  if (!txn_id) {
    showToast("Please select a fraud log", "error");
    return;
  }
  try {
    if (id) {
      await api(`/investigations/${id}`, {
        method: "PUT",
        body: JSON.stringify(body),
      });
      showToast("Investigation updated", "success");
    } else {
      await api("/investigations", {
        method: "POST",
        body: JSON.stringify(body),
      });
      showToast("Investigation opened", "success");
    }
    closeAllModals();
    if (
      document
        .getElementById("page-investigations")
        .classList.contains("active")
    )
      loadInvestigations();
    if (document.getElementById("page-fraud").classList.contains("active"))
      loadFraudLogs();
  } catch (e) {
    showToast("Error: " + e.message, "error");
  }
}

/* ════════════════════════════════════════════════════════
   MERCHANTS
════════════════════════════════════════════════════════ */
async function loadMerchants() {
  document.getElementById("merchants-table").innerHTML = spinner();
  try {
    cache.merchants = await api("/blocked-merchants");
    if (!cache.merchants.length) {
      document.getElementById("merchants-table").innerHTML = emptyState(
        "No blocked merchants",
      );
      return;
    }
    const body = cache.merchants
      .map(
        (m) => `
      <tr>
        <td class="td-mono">#${m.merchant_id}</td>
        <td><strong>${m.merchant_name}</strong></td>
        <td style="color:var(--text-muted)">${m.reason || "—"}</td>
        <td style="font-size:12px;color:var(--text-muted)">${fmtDate(m.blocked_at)}</td>
        <td><button class="btn btn-sm btn-delete" onclick="deleteMerchant(${m.merchant_id})">Unblock</button></td>
      </tr>`,
      )
      .join("");
    document.getElementById("merchants-table").innerHTML = `
      <table>
        <thead><tr><th>ID</th><th>Merchant</th><th>Reason</th><th>Blocked At</th><th>Action</th></tr></thead>
        <tbody>${body}</tbody>
      </table>`;
  } catch (e) {
    document.getElementById("merchants-table").innerHTML = errState(e.message);
  }
}

function openMerchantModal() {
  document.getElementById("merch-name").value = "";
  document.getElementById("merch-reason").value = "";
  openModal("modal-merchant");
}

async function submitMerchant() {
  const body = {
    merchant_name: document.getElementById("merch-name").value.trim(),
    reason: document.getElementById("merch-reason").value.trim(),
  };
  if (!body.merchant_name) {
    showToast("Merchant name required", "error");
    return;
  }
  try {
    await api("/blocked-merchants", {
      method: "POST",
      body: JSON.stringify(body),
    });
    showToast("Merchant blocked", "success");
    closeAllModals();
    loadMerchants();
  } catch (e) {
    showToast("Error: " + e.message, "error");
  }
}

async function deleteMerchant(id) {
  if (!confirm("Remove from blocklist?")) return;
  try {
    await api(`/blocked-merchants/${id}`, { method: "DELETE" });
    showToast("Merchant unblocked", "success");
    loadMerchants();
  } catch (e) {
    showToast("Error: " + e.message, "error");
  }
}

/* ════════════════════════════════════════════════════════
   MODAL HELPERS
════════════════════════════════════════════════════════ */
function openModal(id) {
  document.getElementById("modalOverlay").classList.add("open");
  document.getElementById(id).classList.add("open");
}

function closeAllModals() {
  document.getElementById("modalOverlay").classList.remove("open");
  document
    .querySelectorAll(".modal")
    .forEach((m) => m.classList.remove("open"));
}

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeAllModals();
});

/* ════════════════════════════════════════════════════════
   TOAST
════════════════════════════════════════════════════════ */
let toastTimer = null;
function showToast(msg, type = "info") {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.className = `toast toast-${type} show`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 3200);
}

/* ════════════════════════════════════════════════════════
   UTILS
════════════════════════════════════════════════════════ */
function setTopbarDate() {
  const el = document.getElementById("topbarDate");
  if (el)
    el.textContent = new Date()
      .toLocaleDateString("en-IN", {
        weekday: "short",
        year: "numeric",
        month: "short",
        day: "numeric",
      })
      .toUpperCase();
}

function money(n) {
  if (n == null) return "0.00";
  return parseFloat(n).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function fmtDate(str) {
  if (!str) return "—";
  return new Date(str).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function badge(status) {
  if (!status) return "";
  const key = status.toUpperCase().replace(/[\s-]/g, "_");
  const cls =
    {
      NORMAL: "badge-normal",
      FLAGGED: "badge-flagged",
      FAILED: "badge-failed",
      ACTIVE: "badge-active",
      BLOCKED: "badge-blocked",
      INACTIVE: "badge-inactive",
      PENDING: "badge-pending",
      UNDER_REVIEW: "badge-under_review",
      RESOLVED: "badge-resolved",
      FALSE_ALARM: "badge-false_alarm",
    }[key] || "";
  return `<span class="badge ${cls}">${status}</span>`;
}

function typeBadge(type) {
  if (!type) return "";
  const c = type === "CREDIT" ? "var(--green)" : "var(--red)";
  const b = type === "CREDIT" ? "var(--green-dim)" : "var(--red-dim)";
  return `<span style="font-family:var(--font-mono);font-size:10.5px;font-weight:700;padding:3px 8px;border-radius:20px;background:${b};color:${c}">${type}</span>`;
}

function spinner() {
  return '<div class="loading-spinner"></div>';
}
function emptyState(msg) {
  return `<div class="empty-state"><svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/></svg><p>${msg}</p></div>`;
}
function errState(msg) {
  return `<div class="empty-state" style="color:var(--red)"><p>⚠ ${msg}</p><p style="margin-top:6px;font-size:11px;color:var(--text-muted)">Check MySQL connection and DB_CONFIG in app.py</p></div>`;
}
function dim(t) {
  return `<span style="color:var(--text-muted)">${t}</span>`;
}
function esc(s) {
  return String(s).replace(/'/g, "\\'");
}
