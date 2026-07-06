// State variables
let tenants = [];
let activeTenant = null;

// DOM Elements
const tenantSelect = document.getElementById('tenant-select');
const rulesContainer = document.getElementById('rules-container');
const logsTableBody = document.getElementById('logs-table-body');
const eventsTableBody = document.getElementById('events-table-body');
const btnRefresh = document.getElementById('btn-refresh');

// Stats Elements
const statTotal = document.getElementById('stat-total');
const statSuccess = document.getElementById('stat-success');
const statFailed = document.getElementById('stat-failed');

// Modal Elements
const btnOpenRuleModal = document.getElementById('btn-open-rule-modal');
const btnCloseModal = document.getElementById('btn-close-modal');
const btnCancelRule = document.getElementById('btn-cancel-rule');
const ruleModal = document.getElementById('rule-modal');
const createRuleForm = document.getElementById('create-rule-form');
const btnAddCondition = document.getElementById('btn-add-condition');
const btnAddWebhookAction = document.getElementById('btn-add-webhook-action');
const btnAddSlackAction = document.getElementById('btn-add-slack-action');
const conditionsContainer = document.getElementById('conditions-container');
const actionsContainer = document.getElementById('actions-container');

// Test Forms
const shopifyTestForm = document.getElementById('shopify-test-form');
const customTestForm = document.getElementById('custom-test-form');

// Web Crypto HMAC helpers
async function calculateHmacBase64(secret, message) {
  const encoder = new TextEncoder();
  const keyData = encoder.encode(secret);
  const messageData = encoder.encode(message);
  const cryptoKey = await window.crypto.subtle.importKey(
    'raw',
    keyData,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signature = await window.crypto.subtle.sign(
    'HMAC',
    cryptoKey,
    messageData
  );
  return btoa(String.fromCharCode(...new Uint8Array(signature)));
}

async function calculateHmacHex(secret, message) {
  const encoder = new TextEncoder();
  const keyData = encoder.encode(secret);
  const messageData = encoder.encode(message);
  const cryptoKey = await window.crypto.subtle.importKey(
    'raw',
    keyData,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signature = await window.crypto.subtle.sign(
    'HMAC',
    cryptoKey,
    messageData
  );
  return Array.from(new Uint8Array(signature))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

// --- Ingestion tab switcher ---
document.querySelectorAll('.tab-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
    
    btn.classList.add('active');
    const tabId = btn.getAttribute('data-tab');
    document.getElementById(tabId).classList.add('active');
  });
});

// --- Dynamic Conditions Form ---
function createConditionRow() {
  const row = document.createElement('div');
  row.className = 'dynamic-row condition-row';
  row.innerHTML = `
    <input type="text" placeholder="Field path (e.g. total_price)" required style="flex: 2;">
    <select style="flex: 1.5;">
      <option value="equals">Equals</option>
      <option value="greater_than">Greater Than</option>
      <option value="less_than">Less Than</option>
      <option value="contains">Contains</option>
    </select>
    <input type="text" placeholder="Value" required style="flex: 1.5;">
    <button type="button" class="btn-remove-row">&times;</button>
  `;
  row.querySelector('.btn-remove-row').addEventListener('click', () => row.remove());
  conditionsContainer.appendChild(row);
}

// --- Dynamic Actions Form ---
function createActionRow(type) {
  const row = document.createElement('div');
  row.className = 'dynamic-row action-row';
  row.dataset.type = type;
  
  if (type === 'webhook') {
    row.innerHTML = `
      <div style="flex: 1; display: flex; flex-direction: column; gap: 4px;">
        <span class="badge received" style="align-self: flex-start; font-size: 0.65rem;">Webhook Action</span>
        <input type="text" placeholder="Target Endpoint URL (e.g. https://httpbin.org/post)" required>
      </div>
      <button type="button" class="btn-remove-row" style="margin-top: 15px;">&times;</button>
    `;
  } else if (type === 'slack') {
    row.innerHTML = `
      <div style="flex: 1; display: flex; flex-direction: column; gap: 8px;">
        <span class="badge queued" style="align-self: flex-start; font-size: 0.65rem;">Slack Simulation (Stub)</span>
        <div class="form-row">
          <input type="text" placeholder="Channel (e.g. #sales-alerts)" required style="flex: 1;">
          <input type="text" placeholder="Message template (e.g. Order for {total_price} received!)" required style="flex: 2;">
        </div>
      </div>
      <button type="button" class="btn-remove-row" style="margin-top: 15px;">&times;</button>
    `;
  }
  
  row.querySelector('.btn-remove-row').addEventListener('click', () => row.remove());
  actionsContainer.appendChild(row);
}

// --- API Calls ---

async function fetchTenants() {
  try {
    const res = await fetch('/api/admin/tenants');
    tenants = await res.json();
    
    tenantSelect.innerHTML = '';
    tenants.forEach(tenant => {
      const opt = document.createElement('option');
      opt.value = tenant._id;
      opt.textContent = tenant.name;
      tenantSelect.appendChild(opt);
    });
    
    // Set default active tenant
    const cachedId = localStorage.getItem('activeTenantId');
    const matched = tenants.find(t => t._id === cachedId);
    if (matched) {
      activeTenant = matched;
      tenantSelect.value = cachedId;
    } else if (tenants.length > 0) {
      activeTenant = tenants[0];
      tenantSelect.value = activeTenant._id;
      localStorage.setItem('activeTenantId', activeTenant._id);
    }
  } catch (err) {
    console.error('Error fetching tenants:', err);
  }
}

async function loadTenantData() {
  if (!activeTenant) return;
  
  const headers = { 'X-Tenant-ID': activeTenant._id };
  
  // 1. Fetch Rules
  try {
    const res = await fetch('/api/admin/rules', { headers });
    const rules = await res.json();
    renderRules(rules);
  } catch (err) {
    console.error('Error rules:', err);
  }
  
  // 2. Fetch Events & Logs
  refreshLogsAndEvents();
}

async function refreshLogsAndEvents() {
  if (!activeTenant) return;
  const headers = { 'X-Tenant-ID': activeTenant._id };
  
  try {
    // Fetch logs
    const logsRes = await fetch('/api/admin/logs', { headers });
    const logs = await logsRes.json();
    renderLogs(logs);
    
    // Fetch events
    const eventsRes = await fetch('/api/admin/events', { headers });
    const events = await eventsRes.json();
    renderEvents(events);
  } catch (err) {
    console.error('Error refreshing:', err);
  }
}

// --- Rendering functions ---

function renderRules(rules) {
  rulesContainer.innerHTML = '';
  if (rules.length === 0) {
    rulesContainer.innerHTML = '<div class="loading">No rules configured.</div>';
    return;
  }
  
  rules.forEach(rule => {
    const item = document.createElement('div');
    item.className = 'rule-item';
    
    const conditionsHtml = rule.conditions.length > 0 
      ? rule.conditions.map(c => `<div class="rule-condition-summary">${c.field} <b>${c.operator}</b> "${c.value}"</div>`).join('')
      : '<div class="rule-condition-summary"><i>No conditions (Match All)</i></div>';
      
    const actionsHtml = rule.actions.map(a => {
      if (a.type === 'webhook') {
        return `<span class="rule-action-badge">Webhook ➔ ${a.config.url}</span>`;
      } else {
        return `<span class="rule-action-badge">Slack ➔ ${a.config.channel}</span>`;
      }
    }).join('');

    item.innerHTML = `
      <div class="rule-title-row">
        <h3>${rule.name}</h3>
        <button class="btn danger sm btn-delete-rule" data-id="${rule._id}">Delete</button>
      </div>
      <div class="rule-meta">
        <span>Source: <b class="rule-trigger-tag">${rule.source}</b></span>
        <span>Event: <b class="rule-trigger-tag">${rule.eventType}</b></span>
      </div>
      <div class="rule-details">
        <div style="font-weight: 500; font-size: 0.75rem; margin-bottom: 4px; color: var(--text-main);">Conditions:</div>
        ${conditionsHtml}
        <div style="font-weight: 500; font-size: 0.75rem; margin-top: 8px; margin-bottom: 4px; color: var(--text-main);">Actions:</div>
        ${actionsHtml}
      </div>
    `;
    
    item.querySelector('.btn-delete-rule').addEventListener('click', () => deleteRule(rule._id));
    rulesContainer.appendChild(item);
  });
}

function renderLogs(logs) {
  logsTableBody.innerHTML = '';
  
  let total = 0;
  let success = 0;
  let failed = 0;
  
  if (logs.length === 0) {
    logsTableBody.innerHTML = '<tr><td colspan="7" class="loading">No execution logs found.</td></tr>';
    updateStats(0, 0, 0);
    return;
  }
  
  logs.forEach(log => {
    total++;
    if (log.status === 'success') success++;
    else if (log.status === 'failed') failed++;
    
    const tr = document.createElement('tr');
    
    const time = new Date(log.createdAt).toLocaleTimeString();
    const eventType = log.eventId ? `${log.eventId.source} · ${log.eventId.eventType}` : 'Unknown';
    const ruleName = log.ruleId ? log.ruleId.name : 'Deleted Rule';
    
    const actionStatesHtml = log.actionStates.map(as => {
      let stateClass = 'pending';
      if (as.status === 'success') stateClass = 'success';
      if (as.status === 'failed') stateClass = 'failed';
      if (as.status === 'running') stateClass = 'running';
      
      const typeLabel = log.ruleId?.actions?.[as.actionIndex]?.type || 'action';
      return `<div class="action-state-item"><span class="action-dot ${stateClass}"></span> Action ${as.actionIndex} (${typeLabel})</div>`;
    }).join('');
    
    const statusBadge = `<span class="badge ${log.status}">${log.status}</span>`;
    const errorMsg = log.error ? `<span class="error-cell" title="${log.error}">${log.error}</span>` : '—';
    
    const replayBtn = log.status === 'failed'
      ? `<button class="btn primary sm btn-replay" data-id="${log._id}">Replay</button>`
      : '—';
      
    tr.innerHTML = `
      <td>${time}</td>
      <td><span class="code-inline">${eventType}</span></td>
      <td><b>${ruleName}</b></td>
      <td><div class="action-state-list">${actionStatesHtml}</div></td>
      <td>${statusBadge}</td>
      <td>${errorMsg}</td>
      <td>${replayBtn}</td>
    `;
    
    const btn = tr.querySelector('.btn-replay');
    if (btn) {
      btn.addEventListener('click', () => replayJob(log._id));
    }
    
    logsTableBody.appendChild(tr);
  });
  
  updateStats(total, success, failed);
}

function renderEvents(events) {
  eventsTableBody.innerHTML = '';
  if (events.length === 0) {
    eventsTableBody.innerHTML = '<tr><td colspan="5" class="loading">No webhooks registered.</td></tr>';
    return;
  }
  
  events.forEach(evt => {
    const tr = document.createElement('tr');
    const time = new Date(evt.createdAt).toLocaleTimeString();
    tr.innerHTML = `
      <td>${time}</td>
      <td><span class="code-inline">${evt.externalEventId}</span></td>
      <td><b>${evt.source}</b></td>
      <td><span class="code-inline">${evt.eventType}</span></td>
      <td><span class="badge ${evt.status}">${evt.status}</span></td>
    `;
    eventsTableBody.appendChild(tr);
  });
}

function updateStats(total, success, failed) {
  statTotal.textContent = total;
  statSuccess.textContent = success;
  statFailed.textContent = failed;
}

// --- Action triggers ---

async function deleteRule(id) {
  if (!confirm('Are you sure you want to delete this rule?')) return;
  const headers = { 'X-Tenant-ID': activeTenant._id };
  try {
    await fetch(`/api/admin/rules/${id}`, { method: 'DELETE', headers });
    loadTenantData();
  } catch (err) {
    console.error('Error deleting rule:', err);
  }
}

async function replayJob(logId) {
  const headers = { 'X-Tenant-ID': activeTenant._id };
  try {
    const res = await fetch(`/api/admin/logs/${logId}/replay`, { method: 'POST', headers });
    const data = await res.json();
    if (data.success) {
      alert(`Replay triggered successfully! Job ID: ${data.replayJobId}`);
      setTimeout(refreshLogsAndEvents, 800);
    } else {
      alert(`Replay failed: ${data.message || 'unknown error'}`);
    }
  } catch (err) {
    console.error('Error replaying:', err);
  }
}

// --- Event listeners & handlers ---

tenantSelect.addEventListener('change', () => {
  const id = tenantSelect.value;
  activeTenant = tenants.find(t => t._id === id);
  localStorage.setItem('activeTenantId', id);
  loadTenantData();
});

btnRefresh.addEventListener('click', refreshLogsAndEvents);

// Rule Modal Controls
btnOpenRuleModal.addEventListener('click', () => {
  conditionsContainer.innerHTML = '';
  actionsContainer.innerHTML = '';
  createRuleForm.reset();
  
  // Default dynamic rows
  createConditionRow();
  createActionRow('webhook');
  
  ruleModal.classList.add('active');
});

btnCloseModal.addEventListener('click', () => ruleModal.classList.remove('active'));
btnCancelRule.addEventListener('click', () => ruleModal.classList.remove('active'));

btnAddCondition.addEventListener('click', createConditionRow);
btnAddWebhookAction.addEventListener('click', () => createActionRow('webhook'));
btnAddSlackAction.addEventListener('click', () => createActionRow('slack'));

// Save Rule Form
createRuleForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  
  // Gather Conditions
  const conditions = [];
  document.querySelectorAll('.condition-row').forEach(row => {
    const inputs = row.querySelectorAll('input');
    const select = row.querySelector('select');
    conditions.push({
      field: inputs[0].value.trim(),
      operator: select.value,
      value: inputs[1].value.trim(),
    });
  });
  
  // Gather Actions
  const actions = [];
  document.querySelectorAll('.action-row').forEach(row => {
    const type = row.dataset.type;
    const config = {};
    if (type === 'webhook') {
      config.url = row.querySelector('input').value.trim();
    } else if (type === 'slack') {
      const inputs = row.querySelectorAll('input');
      config.channel = inputs[0].value.trim();
      config.messageTemplate = inputs[1].value;
      
      // Allow testing failure if they want
      if (inputs[1].value.includes('FAIL')) {
        config.simulateFailure = true;
      }
    }
    actions.push({ type, config });
  });
  
  const ruleData = {
    name: document.getElementById('rule-name').value.trim(),
    source: document.getElementById('rule-source').value,
    eventType: document.getElementById('rule-event-type').value.trim(),
    conditions,
    actions,
  };
  
  const headers = {
    'Content-Type': 'application/json',
    'X-Tenant-ID': activeTenant._id,
  };
  
  try {
    const res = await fetch('/api/admin/rules', {
      method: 'POST',
      headers,
      body: JSON.stringify(ruleData),
    });
    
    if (res.ok) {
      ruleModal.classList.remove('active');
      loadTenantData();
    } else {
      const err = await res.json();
      alert(`Failed to save rule: ${err.message || 'unknown error'}`);
    }
  } catch (err) {
    console.error('Error saving rule:', err);
  }
});

// --- Webhook Simulation submissions ---

shopifyTestForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!activeTenant) return;
  
  const topic = document.getElementById('shop-topic').value;
  let webhookId = document.getElementById('shop-order-id').value;
  if (!webhookId) {
    webhookId = 'wh_shp_' + Math.random().toString(36).substring(2, 15);
    document.getElementById('shop-order-id').value = webhookId;
  }
  
  const price = parseFloat(document.getElementById('shop-price').value);
  const currency = document.getElementById('shop-currency').value;
  const email = document.getElementById('shop-email').value;
  
  const payload = {
    id: Math.floor(Math.random() * 10000000),
    total_price: price,
    currency: currency,
    customer: {
      email: email,
      name: 'Simulated Shopify Buyer'
    }
  };
  
  const payloadStr = JSON.stringify(payload);
  
  // Calculate HMAC using Web Crypto
  const hmac = await calculateHmacBase64(activeTenant.shopifySecret, payloadStr);
  
  const headers = {
    'Content-Type': 'application/json',
    'X-Shopify-Webhook-Id': webhookId,
    'X-Shopify-Topic': topic,
    'X-Shopify-Hmac-Sha256': hmac,
  };
  
  try {
    const res = await fetch(`/api/webhooks/${activeTenant._id}/shopify`, {
      method: 'POST',
      headers,
      body: payloadStr,
    });
    
    const result = await res.json();
    console.log('Shopify webhook response:', result);
    
    // Refresh tables after a short delay to let BullMQ run the jobs
    setTimeout(refreshLogsAndEvents, 800);
  } catch (err) {
    console.error('Error sending Shopify webhook:', err);
  }
});

customTestForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!activeTenant) return;
  
  const event = document.getElementById('custom-event').value;
  let idempotency = document.getElementById('custom-idempotency').value;
  if (!idempotency) {
    idempotency = 'wh_cst_' + Math.random().toString(36).substring(2, 15);
    document.getElementById('custom-idempotency').value = idempotency;
  }
  
  const rawPayload = document.getElementById('custom-payload').value;
  let parsedPayload;
  try {
    parsedPayload = JSON.parse(rawPayload);
  } catch (err) {
    alert('Invalid JSON in payload');
    return;
  }
  
  const payloadStr = JSON.stringify(parsedPayload);
  
  // Calculate Hex HMAC
  const hmac = await calculateHmacHex(activeTenant.customSecret, payloadStr);
  
  const headers = {
    'Content-Type': 'application/json',
    'X-Idempotency-Key': idempotency,
    'X-Event-Type': event,
    'X-Debales-Signature': hmac,
  };
  
  try {
    const res = await fetch(`/api/webhooks/${activeTenant._id}/custom`, {
      method: 'POST',
      headers,
      body: payloadStr,
    });
    
    const result = await res.json();
    console.log('Custom webhook response:', result);
    
    setTimeout(refreshLogsAndEvents, 800);
  } catch (err) {
    console.error('Error sending custom webhook:', err);
  }
});

// --- Bootstrapping ---
async function init() {
  await fetchTenants();
  await loadTenantData();
}

init();
