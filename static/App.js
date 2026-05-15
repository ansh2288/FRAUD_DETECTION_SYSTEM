/**
 * FraudShield v2 — Core Application Logic
 * Refactored for modularity and modern UI integration.
 */

// ── Application State ──────────────────────────────────────────
let currentUser = null;
const cache = {
    transactions: [],
    customers: [],
    accounts: [],
    investigations: [],
    merchants: [],
    investigators: []
};

// ── Navigation Configuration ─────────────────────────────────────
const NAV_CONFIG = {
    admin: [
        { id: "dashboard", label: "Dashboard", icon: "layout-dashboard" },
        { id: "transactions", label: "Transactions", icon: "arrow-left-right" },
        { id: "customers", label: "Customers", icon: "users" },
        { id: "accounts", label: "Accounts", icon: "building" },
        { id: "fraud", label: "Fraud Logs", icon: "shield-alert" },
        { id: "investigations", label: "Investigations", icon: "search" },
        { id: "merchants", label: "Blocked Merchants", icon: "store" },
        { id: "history", label: "Account History", icon: "history" }
    ],
    investigator: [
        { id: "dashboard", label: "Dashboard", icon: "layout-dashboard" },
        { id: "fraud", label: "Fraud Logs", icon: "shield-alert" },
        { id: "investigations", label: "Investigations", icon: "search" },
        { id: "merchants", label: "Blocked Merchants", icon: "store" }
    ],
    customer: [
        { id: "dashboard", label: "Dashboard", icon: "layout-dashboard" },
        { id: "accounts", label: "My Accounts", icon: "building" },
        { id: "transactions", label: "My Transactions", icon: "arrow-left-right" },
        { id: "alerts", label: "Fraud Alerts", icon: "bell-ring" },
        { id: "history", label: "Account History", icon: "history" }
    ]
};

// ── Boot & Initialization ────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
    initApp();
});

async function initApp() {
    updateTopbarDate();
    try {
        const user = await api('/auth/me');
        currentUser = user;
        bootAuthorizedSession();
    } catch (e) {
        showLoginScreen();
    }
}

function showLoginScreen() {
    document.getElementById('login-screen').classList.remove('hidden');
    document.getElementById('app-shell').classList.add('hidden');
}

function bootAuthorizedSession() {
    document.getElementById('login-screen').classList.add('hidden');
    document.getElementById('app-shell').classList.remove('hidden');

    // Update Sidebar User Info
    document.getElementById('sf-username').textContent = currentUser.username;
    document.getElementById('sf-role').textContent = currentUser.role;
    document.getElementById('sf-avatar').textContent = currentUser.username.charAt(0).toUpperCase();
    document.getElementById('welcome-name').textContent = currentUser.username;

    renderSidebar();

    // Init page filters
    document.querySelectorAll('.filter-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const parent = btn.parentElement;
            parent.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            handleFilterChange(btn.closest('.page-view').id, btn.dataset.filter);
        });
    });

    // Default Page
    switchPage('dashboard');
}

// ── Sidebar & Navigation ─────────────────────────────────────────
function renderSidebar() {
    const nav = document.getElementById('sidebar-nav');
    const items = NAV_CONFIG[currentUser.role] || [];

    nav.innerHTML = items.map(item => `
        <a href="#" class="nav-item" data-id="${item.id}">
            <i data-lucide="${item.icon}"></i>
            <span>${item.label}</span>
        </a>
    `).join('');

    lucide.createIcons();

    nav.querySelectorAll('.nav-item').forEach(link => {
        link.addEventListener('click', (e) => {
            e.preventDefault();
            switchPage(link.dataset.id);
        });
    });
}

function switchPage(pageId) {
    // UI Updates
    document.querySelectorAll('.nav-item').forEach(i => i.classList.toggle('active', i.dataset.id === pageId));
    document.querySelectorAll('.page-view').forEach(p => p.classList.add('hidden'));

    const targetPage = document.getElementById(`page-${pageId}`);
    if (targetPage) {
        targetPage.classList.remove('hidden');
        document.getElementById('pageTitle').textContent =
            NAV_CONFIG[currentUser.role].find(n => n.id === pageId)?.label || "Platform";
    }

    // Data Loading
    const loaders = {
        dashboard: loadDashboard,
        transactions: loadTransactions,
        customers: loadCustomers,
        accounts: loadAccounts,
        fraud: loadFraudLogs,
        investigations: loadInvestigations,
        merchants: loadMerchants,
        history: loadHistory,
        alerts: loadAlerts
    };

    if (loaders[pageId]) loaders[pageId]();
}

// ── API Wrapper ──────────────────────────────────────────────────
async function api(path, options = {}) {
    const defaultHeaders = { 'Content-Type': 'application/json' };
    const config = {
        ...options,
        headers: { ...defaultHeaders, ...options.headers },
        credentials: 'same-origin'
    };

    const response = await fetch(path, config);
    const data = await response.json();

    if (!response.ok) {
        throw new Error(data.error || `Request failed with status ${response.status}`);
    }
    return data;
}

// ── AUTH LOGIC ───────────────────────────────────────────────────
async function doLogin() {
    const username = document.getElementById('login-username').value.trim();
    const password = document.getElementById('login-password').value.trim();
    const errorEl = document.getElementById('login-error');

    if (!username || !password) {
        errorEl.textContent = "Please enter both credentials.";
        return;
    }

    try {
        const res = await api('/auth/login', {
            method: 'POST',
            body: JSON.stringify({ username, password })
        });
        currentUser = res;
        bootAuthorizedSession();
    } catch (e) {
        errorEl.textContent = e.message;
    }
}

async function doLogout() {
    try {
        await api('/auth/logout', { method: 'POST' });
        currentUser = null;
        showLoginScreen();
    } catch (e) {
        console.error("Logout error", e);
        showLoginScreen();
    }
}

// ── DATA LOADERS ──────────────────────────────────────────────────
async function loadDashboard() {
    try {
        const txns = await api('/transactions');
        const accounts = await api('/accounts');

        document.getElementById('stat-total').textContent = txns.length;
        document.getElementById('stat-flagged').textContent = txns.filter(t => t.status === 'FLAGGED').length;
        document.getElementById('stat-failed').textContent = txns.filter(t => t.status === 'FAILED').length;
        document.getElementById('stat-accounts').textContent = accounts.filter(a => a.status === 'ACTIVE').length;

        const recentFlagged = txns.filter(t => t.status === 'FLAGGED').slice(0, 5);
        renderTable('dash-flagged-table', recentFlagged, ['ID', 'Customer', 'Amt', 'Date', 'Status'], true);

        if (currentUser.role !== 'customer') {
            const investigations = await api('/investigations?status=PENDING');
            renderMiniInvs(investigations.slice(0, 5));
        } else {
            document.getElementById('dash-investigations').innerHTML = '<p class="text-muted">No pending alerts.</p>';
        }
    } catch (e) {
        showToast(e.message, 'error');
    }
}

async function loadTransactions() {
    const tableId = 'transactions-table';
    document.getElementById(tableId).innerHTML = '<div class="p-8 text-center"><p>Loading...</p></div>';
    try {
        cache.transactions = await api('/transactions');
        renderTransactionsTable();
    } catch (e) {
        showToast(e.message, 'error');
    }
}

function renderTransactionsTable() {
    const filter = document.querySelector('#page-transactions .filter-btn.active').dataset.filter;
    const data = filter === 'ALL' ? cache.transactions : cache.transactions.filter(t => t.status === filter);
    renderTable('transactions-table', data, ['ID', 'Account', 'Customer', 'Type', 'Amount', 'Merchant', 'Date', 'Status', 'Actions']);
}

async function loadCustomers() {
    try {
        cache.customers = await api('/customers');
        renderCustomersTable(cache.customers);
    } catch (e) {
        showToast(e.message, 'error');
    }
}

function renderCustomersTable(data) {
    if (!data || data.length === 0) {
        document.getElementById('customers-table').innerHTML = '<p class="p-8 text-center text-muted">No customers found.</p>';
        return;
    }

    const html = `
        <table>
            <thead>
                <tr>
                    <th>ID</th>
                    <th>Name</th>
                    <th>Email</th>
                    <th>Accounts</th>
                    <th>Location</th>
                    <th>Actions</th>
                </tr>
            </thead>
            <tbody>
                ${data.map(c => `
                    <tr>
                        <td class="td-mono td-strong">#${c.customer_id}</td>
                        <td class="td-strong">${c.name}</td>
                        <td class="td-dim">${c.email}</td>
                        <td>${c.account_count || 0}</td>
                        <td>${c.city || 'N/A'}, ${c.state || ''}</td>
                        <td>
                            <div class="flex gap-2">
                                <button onclick="openCustomerModal(${c.customer_id})" class="btn btn-ghost" style="padding: 6px 12px; font-size: 13px;">Edit</button>
                                <button onclick="deleteCustomer(${c.customer_id})" class="btn btn-ghost text-error" style="padding: 6px 12px; font-size: 13px;">Delete</button>
                            </div>
                        </td>
                    </tr>
                `).join('')}
            </tbody>
        </table>
    `;
    document.getElementById('customers-table').innerHTML = html;
}

async function loadAccounts() {
    try {
        cache.accounts = await api('/accounts');
        renderAccountsTable();
    } catch (e) {
        showToast(e.message, 'error');
    }
}

function renderAccountsTable() {
    const filter = document.querySelector('#page-accounts .filter-btn.active').dataset.filter;
    const data = filter === 'ALL' ? cache.accounts : cache.accounts.filter(a => a.status === filter);

    const html = `
        <table>
            <thead>
                <tr>
                    <th>ID</th>
                    <th>Acc Number</th>
                    <th>Customer</th>
                    <th>Type</th>
                    <th>Balance</th>
                    <th>Status</th>
                    <th>Actions</th>
                </tr>
            </thead>
            <tbody>
                ${data.map(a => `
                    <tr>
                        <td class="td-mono td-strong">#${a.account_id}</td>
                        <td class="td-mono">${a.account_number}</td>
                        <td class="td-strong">${a.customer_name}</td>
                        <td class="td-dim">${a.account_type}</td>
                        <td class="td-mono td-strong" style="color: #fff;">₹${money(a.balance)}</td>
                        <td>${badge(a.status)}</td>
                        <td>
                            <div class="flex gap-2">
                                <button onclick="loadAccountHistory(${a.account_id})" class="btn btn-ghost" style="padding: 6px 12px; font-size: 13px;">History</button>
                                ${a.status === 'BLOCKED' ? `<button onclick="unblockAccount(${a.account_id})" class="btn btn-primary" style="padding: 6px 12px; font-size: 13px;">Unblock</button>` : ''}
                                ${currentUser && currentUser.role === 'admin' ? `<button onclick="deleteAccount(${a.account_id})" class="btn btn-ghost text-error" style="padding: 6px 12px; font-size: 13px;">Delete</button>` : ''}
                            </div>
                        </td>
                    </tr>
                `).join('')}
            </tbody>
        </table>
    `;
    document.getElementById('accounts-table').innerHTML = html;
}

async function loadFraudLogs() {
    try {
        const logs = await api('/fraud-logs');
        const html = `
            <table>
                <thead>
                    <tr>
                        <th>ID</th>
                        <th>TXN ID</th>
                        <th>Fraud Reason</th>
                        <th>Logged At</th>
                        <th>Actions</th>
                    </tr>
                </thead>
                <tbody>
                    ${logs.map(l => `
                        <tr>
                            <td class="td-dim">#${l.log_id || '—'}</td>
                            <td class="td-mono td-strong">#${l.transaction_id}</td>
                            <td class="text-error td-strong">${l.reason}</td>
                            <td class="td-dim">${fmtDate(l.created_at)}</td>
                            <td>
                                <button onclick="openInvestigationModal(null, ${l.transaction_id})" class="btn btn-ghost" style="padding: 6px 12px; font-size: 13px;">Investigate</button>
                            </td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>
        `;
        document.getElementById('fraud-logs-table').innerHTML = html;
    } catch (e) {
        showToast(e.message, 'error');
    }
}

async function loadInvestigations() {
    try {
        cache.investigations = await api('/investigations');
        renderInvestigationsTable();
    } catch (e) {
        showToast(e.message, 'error');
    }
}

function renderInvestigationsTable() {
    const filter = document.querySelector('#page-investigations .filter-btn.active').dataset.filter;
    const data = filter === 'ALL' ? cache.investigations : cache.investigations.filter(i => i.investigation_status === filter);

    const html = `
        <table>
            <thead>
                <tr>
                    <th>ID</th>
                    <th>TXN ID</th>
                    <th>Investigator</th>
                    <th>Customer</th>
                    <th>Status</th>
                    <th>Created</th>
                    <th>Actions</th>
                </tr>
            </thead>
            <tbody>
                ${data.map(i => `
                    <tr>
                        <td class="td-mono td-strong">#${i.investigation_id}</td>
                        <td class="td-mono">#${i.transaction_id}</td>
                        <td class="td-strong">${i.investigator_name || 'Unassigned'}</td>
                        <td class="td-dim">${i.customer_name}</td>
                        <td>${badge(i.investigation_status)}</td>
                        <td class="td-dim">${fmtDate(i.created_at)}</td>
                        <td>
                            <button onclick="openInvestigationModal(${i.investigation_id}, ${i.transaction_id})" class="btn btn-ghost" style="padding: 6px 12px; font-size: 13px;">Manage</button>
                        </td>
                    </tr>
                `).join('')}
            </tbody>
        </table>
    `;
    document.getElementById('investigations-table').innerHTML = html;
}

async function loadMerchants() {
    try {
        const data = await api('/blocked-merchants');
        const html = `
            <table>
                <thead>
                    <tr>
                        <th>ID</th>
                        <th>Merchant Name</th>
                        <th>Reason</th>
                        <th>Actions</th>
                    </tr>
                </thead>
                <tbody>
                    ${data.map(m => `
                        <tr>
                            <td class="td-mono td-strong">#${m.merchant_id}</td>
                            <td class="td-strong">${m.merchant_name}</td>
                            <td class="td-dim">${m.reason || 'No reason provided'}</td>
                            <td>
                                <button onclick="deleteMerchant(${m.merchant_id})" class="btn btn-ghost text-error" style="padding: 6px 12px; font-size: 13px;">Unblock</button>
                            </td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>
        `;
        document.getElementById('merchants-table').innerHTML = html;
    } catch (e) {
        showToast(e.message, 'error');
    }
}

async function loadHistory() {
    document.getElementById('history-account-list').innerHTML = '<p class="p-4 text-center">Loading...</p>';
    try {
        const accounts = await api('/accounts');
        document.getElementById('history-account-list').innerHTML = accounts.map(a => `
            <div onclick="selectHistoryAccount(${a.account_id}, '${a.account_number}')" class="history-acc-item" data-id="${a.account_id}">
                <div class="td-mono td-strong" style="font-size: 14px;">${a.account_number}</div>
                <div style="font-size: 12px; color: var(--text-tertiary);">${a.customer_name}</div>
            </div>
        `).join('');
    } catch (e) {
        showToast(e.message, 'error');
    }
}

async function selectHistoryAccount(aid, accNum) {
    document.querySelectorAll('.history-acc-item').forEach(i => i.style.background = 'transparent');
    const activeItem = document.querySelector(`.history-acc-item[data-id="${aid}"]`);
    if (activeItem) activeItem.style.background = 'var(--bg-surface)';

    document.getElementById('history-panel-title').textContent = `Activity for Account ${accNum}`;
    document.getElementById('history-txn-table').innerHTML = '<p class="p-8 text-center">Loading...</p>';

    try {
        const txns = await api(`/api/account-history/${aid}`);
        renderTable('history-txn-table', txns, ['ID', 'Type', 'Amount', 'Date', 'Status'], false);
    } catch (e) {
        showToast(e.message, 'error');
    }
}

async function loadAlerts() {
    try {
        const data = await api('/my-fraud-alerts');
        renderTable('alerts-table', data, ['ID', 'Amt', 'Reason', 'Date'], false);
    } catch (e) {
        showToast(e.message, 'error');
    }
}

// ── UTILITY HELPERS ──────────────────────────────────────────────
function handleFilterChange(pageId, filter) {
    if (pageId === 'page-transactions') renderTransactionsTable();
    if (pageId === 'page-accounts') renderAccountsTable();
    if (pageId === 'page-investigations') renderInvestigationsTable();
}

function renderTable(containerId, data, columns, compact = false) {
    const container = document.getElementById(containerId);
    if (!data || data.length === 0) {
        container.innerHTML = `<p class="p-8 text-center text-muted">No records available.</p>`;
        return;
    }

    const html = `
        <table>
            <thead>
                <tr>${columns.map(c => `<th>${c}</th>`).join('')}</tr>
            </thead>
            <tbody>
                ${data.map(row => `
                    <tr>
                        ${columns.map(col => {
        if (col === 'ID') return `<td class="td-mono td-strong">#${row.transaction_id || row.id || ''}</td>`;
        if (col === 'Amt' || col === 'Amount') return `<td class="td-mono td-strong" style="color: #fff;">₹${money(row.amount)}</td>`;
        if (col === 'Account') return `<td class="td-mono">${row.account_number || row.account_id}</td>`;
        if (col === 'Customer') return `<td class="td-strong">${row.customer_name || '—'}</td>`;
        if (col === 'Date') return `<td class="td-dim" style="font-size: 13px;">${fmtDate(row.transaction_date || row.created_at)}</td>`;
        if (col === 'Status') return `<td>${badge(row.status || row.investigation_status)}</td>`;
        if (col === 'Type') return `<td>${typeBadge(row.transaction_type)}</td>`;
        if (col === 'Merchant') return `<td>${row.merchant_name || '—'}</td>`;
        if (col === 'Reason') return `<td class="text-error td-strong">${row.fraud_reason || row.reason}</td>`;
        if (col === 'Actions') {
            const investigateBtn = row.status === 'FLAGGED' ? `<button onclick="openInvestigationModal(null, ${row.transaction_id})" class="btn btn-ghost" style="padding: 6px 12px; font-size: 13px;">Investigate</button>` : '';
            const deleteBtn = (currentUser && currentUser.role === 'admin') ? `<button onclick="deleteTransaction(${row.transaction_id})" class="btn btn-ghost text-error" style="padding: 6px 12px; font-size: 13px;">Delete</button>` : '';
            const empty = (!investigateBtn && !deleteBtn) ? '—' : '';
            return `<td><div class="flex gap-2">${investigateBtn}${deleteBtn}${empty}</div></td>`;
        }
        return `<td>${row[col.toLowerCase()] || ''}</td>`;
    }).join('')}
                    </tr>
                `).join('')}
            </tbody>
        </table>
    `;
    container.innerHTML = html;
}

function renderMiniInvs(data) {
    const container = document.getElementById('dash-investigations');
    container.innerHTML = data.map(inv => `
        <div class="flex items-center gap-4 mb-4 p-3 rounded-md border" style="background: var(--bg-surface); border-color: var(--border-strong);">
            <div style="width: 8px; height: 8px; border-radius: 50%; background: var(--warning); box-shadow: 0 0 10px var(--warning);"></div>
            <div class="flex-1">
                <div class="td-mono td-strong" style="font-size: 14px; color: #fff;">TXN #${inv.transaction_id} — ₹${money(inv.amount)}</div>
                <div style="font-size: 12px; color: var(--text-tertiary);">${inv.investigator_name || 'Unassigned'} · ${inv.customer_name}</div>
            </div>
            <button onclick="switchPage('investigations')" class="btn btn-ghost" style="padding: 4px; border-radius: 50%;"><i data-lucide="chevron-right" style="width: 16px;"></i></button>
        </div>
    `).join('');
    lucide.createIcons();
}

// ── MODAL SYSTEM ─────────────────────────────────────────────────
function openModal(modalId) {
    document.getElementById('modal-container').classList.remove('hidden');
    document.querySelectorAll('.modal').forEach(m => m.classList.add('hidden'));
    document.getElementById(modalId).classList.remove('hidden');
    lucide.createIcons();
}

function closeAllModals() {
    document.getElementById('modal-container').classList.add('hidden');
    document.querySelectorAll('.modal').forEach(m => m.classList.add('hidden'));
}

async function openCustomerModal(id = null) {
    const fields = ['cust-id', 'cust-name', 'cust-email', 'cust-street', 'cust-city', 'cust-state', 'cust-phones'];
    fields.forEach(f => document.getElementById(f).value = '');
    document.getElementById('customer-modal-title').textContent = id ? 'Edit Customer' : 'Add Customer';

    if (id) {
        try {
            const data = await api(`/customers/${id}`);
            document.getElementById('cust-id').value = data.customer_id;
            document.getElementById('cust-name').value = data.name;
            document.getElementById('cust-email').value = data.email;
            document.getElementById('cust-street').value = data.street || '';
            document.getElementById('cust-city').value = data.city || '';
            document.getElementById('cust-state').value = data.state || '';
            document.getElementById('cust-phones').value = (data.phone_numbers || '').replace(/, /g, '\n');
        } catch (e) {
            showToast(e.message, 'error');
            return;
        }
    }
    openModal('modal-customer');
}

async function submitCustomer() {
    const id = document.getElementById('cust-id').value;
    const body = {
        name: document.getElementById('cust-name').value.trim(),
        email: document.getElementById('cust-email').value.trim(),
        street: document.getElementById('cust-street').value.trim(),
        city: document.getElementById('cust-city').value.trim(),
        state: document.getElementById('cust-state').value.trim(),
        phones: document.getElementById('cust-phones').value.split('\n').map(p => p.trim()).filter(Boolean)
    };

    try {
        await api(id ? `/customers/${id}` : '/customers', {
            method: id ? 'PUT' : 'POST',
            body: JSON.stringify(body)
        });
        showToast(`Customer ${id ? 'updated' : 'created'} successfully`, 'success');
        closeAllModals();
        loadCustomers();
    } catch (e) {
        showToast(e.message, 'error');
    }
}

async function openAccountModal() {
    const select = document.getElementById('acc-customer-select');
    try {
        const customers = await api('/customers');
        let html = '<option value="">— Select Customer —</option>';
        customers.forEach(c => {
            html += `<option value="${c.customer_id}">#${c.customer_id} — ${c.name}</option>`;
        });
        select.innerHTML = html;
    } catch (e) { }
    openModal('modal-account');
}

async function submitAccount() {
    const body = {
        customer_id: parseInt(document.getElementById('acc-customer-select').value),
        account_number: document.getElementById('acc-number').value.trim(),
        balance: parseFloat(document.getElementById('acc-balance').value) || 0,
        account_type: document.getElementById('acc-type').value
    };

    try {
        await api('/accounts', { method: 'POST', body: JSON.stringify(body) });
        showToast("Account created", "success");
        closeAllModals();
        loadAccounts();
    } catch (e) {
        showToast(e.message, 'error');
    }
}

function openNewTransactionModal() {
    openModal('modal-transaction');
}

async function submitTransaction() {
    const body = {
        account_number: document.getElementById('txn-account-number').value.trim(),
        transaction_type: document.getElementById('txn-type').value,
        amount: parseFloat(document.getElementById('txn-amount').value),
        merchant_name: document.getElementById('txn-merchant').value.trim() || null,
        location: document.getElementById('txn-location').value.trim() || null,
        description: document.getElementById('txn-desc').value.trim() || null
    };

    try {
        const res = await api('/transactions', { method: 'POST', body: JSON.stringify(body) });
        closeAllModals();

        const icons = { NORMAL: 'check-circle', FLAGGED: 'alert-triangle', FAILED: 'x-circle' };
        const colors = { NORMAL: 'var(--success)', FLAGGED: 'var(--warning)', FAILED: 'var(--error)' };

        document.getElementById('txn-result-body').innerHTML = `
            <div class="mb-4" style="color: ${colors[res.status]};"><i data-lucide="${icons[res.status]}" style="width: 64px; height: 64px;"></i></div>
            <h3 style="font-size: 24px;">${res.status}</h3>
            <p class="text-muted mt-2">${res.message}</p>
        `;
        openModal('modal-txn-result');
        loadDashboard();
        if (!document.getElementById('page-transactions').classList.contains('hidden')) loadTransactions();
    } catch (e) {
        showToast(e.message, 'error');
    }
}

async function openInvestigationModal(invId, txnId) {
    document.getElementById('inv-id').value = invId || '';
    document.getElementById('inv-tid').value = txnId;
    document.getElementById('inv-txn-brief').innerHTML = '<p>Loading transaction details...</p>';

    // Load Investigators
    const investigatorSelect = document.getElementById('inv-user-select');
    try {
        const investigators = await api('/investigators');
        let html = '<option value="">— Unassigned —</option>';
        investigators.forEach(i => {
            html += `<option value="${i.username}">${i.username}</option>`;
        });
        investigatorSelect.innerHTML = html;
    } catch (e) { }

    // Load Data
    try {
        const txn = await api(`/transactions/${txnId}`);
        document.getElementById('inv-txn-brief').innerHTML = `
            <div class="flex justify-between items-center">
                <span class="text-secondary">TXN #${txn.transaction_id}</span>
                <span class="td-mono td-strong" style="color: #fff;">₹${money(txn.amount)}</span>
            </div>
            <div class="mt-2 td-strong">Cust: ${txn.customer_name}</div>
            <div style="font-size: 13px; color: var(--text-tertiary);">${txn.merchant_name || 'No merchant'} · ${txn.location || 'Unknown'}</div>
        `;

        if (invId) {
            const inv = await api(`/investigations/${invId}`);
            document.getElementById('inv-user-select').value = inv.investigator_name || '';
            document.getElementById('inv-status-select').value = inv.investigation_status || 'PENDING';
            document.getElementById('inv-notes').value = inv.notes || '';
        } else {
            document.getElementById('inv-status-select').value = 'PENDING';
            document.getElementById('inv-notes').value = '';
        }
    } catch (e) {
        showToast("Error loading investigation data", "error");
    }

    openModal('modal-investigation');
}

async function submitInvestigation() {
    const invId = document.getElementById('inv-id').value;
    const body = {
        transaction_id: parseInt(document.getElementById('inv-tid').value),
        investigator_name: document.getElementById('inv-user-select').value,
        investigation_status: document.getElementById('inv-status-select').value,
        notes: document.getElementById('inv-notes').value.trim()
    };

    console.log('Submitting investigation:', body, 'invId:', invId);

    try {
        await api(invId ? `/investigations/${invId}` : '/investigations', {
            method: invId ? 'PUT' : 'POST',
            body: JSON.stringify(body)
        });
        showToast(`Investigation ${invId ? 'updated' : 'opened'}`, 'success');
        closeAllModals();
        loadInvestigations();
    } catch (e) {
        console.error('Investigation error:', e);
        showToast(e.message, 'error');
    }
}

function openMerchantModal() {
    document.getElementById('merc-name').value = '';
    document.getElementById('merc-reason').value = '';
    openModal('modal-merchant');
}

async function submitMerchant() {
    const body = {
        merchant_name: document.getElementById('merc-name').value.trim(),
        reason: document.getElementById('merc-reason').value.trim()
    };

    if (!body.merchant_name) {
        showToast('Merchant name is required', 'error');
        return;
    }

    try {
        await api('/blocked-merchants', { method: 'POST', body: JSON.stringify(body) });
        showToast('Merchant blocked successfully', 'success');
        closeAllModals();
        loadMerchants();
    } catch (e) {
        showToast(e.message, 'error');
    }
}

async function deleteMerchant(mid) {
    if (confirm('Unblock this merchant?')) {
        try {
            await api(`/blocked-merchants/${mid}`, { method: 'DELETE' });
            showToast('Merchant unblocked', 'success');
            loadMerchants();
        } catch (e) {
            showToast(e.message, 'error');
        }
    }
}

async function deleteCustomer(cid) {
    if (confirm('Delete this customer? This action cannot be undone.')) {
        try {
            await api(`/customers/${cid}`, { method: 'DELETE' });
            showToast('Customer deleted', 'success');
            loadCustomers();
        } catch (e) {
            showToast(e.message, 'error');
        }
    }
}

async function unblockAccount(aid) {
    try {
        await api(`/accounts/${aid}/unblock`, { method: 'PUT' });
        showToast('Account reactivated', 'success');
        loadAccounts();
    } catch (e) {
        showToast(e.message, 'error');
    }
}

async function deleteAccount(aid) {
    if (confirm('Delete this account? All transactions under it will also be deleted. This cannot be undone.')) {
        try {
            await api(`/accounts/${aid}`, { method: 'DELETE' });
            showToast('Account deleted', 'success');
            loadAccounts();
        } catch (e) {
            showToast(e.message, 'error');
        }
    }
}

async function deleteTransaction(tid) {
    if (confirm('Delete this transaction? This cannot be undone.')) {
        try {
            await api(`/transactions/${tid}`, { method: 'DELETE' });
            showToast('Transaction deleted', 'success');
            loadTransactions();
            loadDashboard();
        } catch (e) {
            showToast(e.message, 'error');
        }
    }
}

async function loadAccountHistory(aid) {
    switchPage('history');
    await selectHistoryAccount(aid, `Account #${aid}`);
}

// ── FORMATTERS ───────────────────────────────────────────────────
function money(val) { return parseFloat(val || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 }); }
function fmtDate(str) { 
    if (!str) return '—';
    // Parse the date and force it to display in Indian Standard Time (Asia/Kolkata)
    const d = new Date(str);
    // If the backend naive date was forced to GMT by JSON serialization, compensate
    // so that it doesn't double-add the 5.5 hour offset
    if (typeof str === 'string' && str.includes('GMT')) {
        return new Date(str.replace(' GMT', '')).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
    }
    return d.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
}

function badge(status) {
    const s = (status || '').toUpperCase();
    let cls = 'badge-success';
    if (s === 'FLAGGED' || s === 'PENDING' || s === 'IN_PROGRESS') cls = 'badge-warning';
    if (s === 'FAILED' || s === 'BLOCKED' || s === 'CLOSED') cls = 'badge-error';
    return `<span class="badge ${cls}">${s}</span>`;
}

function typeBadge(type) {
    const t = (type || 'DEBIT').toUpperCase();
    let cls = 'type-debit';
    if (t === 'CREDIT') cls = 'type-credit';
    if (t === 'TRANSFER') cls = 'type-transfer';
    return `<span class="type-label ${cls}">${t}</span>`;
}

function updateTopbarDate() {
    document.getElementById('topbar-date').textContent = new Date().toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
}

function showToast(msg, type = 'success') {
    const toast = document.getElementById('toast');
    const icon = document.getElementById('toast-icon');
    const msgEl = document.getElementById('toast-msg');

    toast.style.background = type === 'success' ? 'var(--success)' : 'var(--error)';
    toast.style.color = 'white';
    icon.setAttribute('data-lucide', type === 'success' ? 'check-circle' : 'alert-circle');
    msgEl.textContent = msg;

    lucide.createIcons();
    toast.classList.remove('hidden');
    toast.style.transform = 'translateY(0)';

    setTimeout(() => {
        toast.style.transform = 'translateY(100px)';
        setTimeout(() => toast.classList.add('hidden'), 300);
    }, 4000);
}