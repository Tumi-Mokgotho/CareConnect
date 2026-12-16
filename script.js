document.addEventListener('DOMContentLoaded', () => {
  'use strict';

  const page = window.location.pathname.split('/').pop() || 'index.html';
  const isLoginPage = page === 'index.html';
  const byId = id => document.getElementById(id);

  async function api(path, options = {}) {
    const response = await fetch(`/api${path}`, {
      credentials: 'same-origin',
      ...options,
      headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(options.headers || {}) }
    });
    if (response.status === 204) return null;
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || 'Request failed. Please try again.');
    return payload;
  }

  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);

  function notify(message, type = 'success') {
    document.querySelector('.notification')?.remove();
    const element = document.createElement('div');
    element.className = `notification ${type}`;
    element.setAttribute('role', 'status');
    element.textContent = message;
    document.body.appendChild(element);
    window.setTimeout(() => element.remove(), 4500);
  }

  function setButtonBusy(button, busy, text) {
    if (!button) return;
    if (busy) {
      button.dataset.originalText = button.textContent;
      button.disabled = true;
      button.textContent = text;
    } else {
      button.disabled = false;
      button.textContent = button.dataset.originalText || text;
      delete button.dataset.originalText;
    }
  }

  function attachLogout(user) {
    const sidebar = document.querySelector('.sidebar-user');
    const info = sidebar?.querySelector('div:last-child');
    if (!info || info.querySelector('.logout-btn')) return;
    const name = info.querySelector('.user-name');
    const role = info.querySelector('.user-role');
    if (name) name.textContent = user.name;
    if (role) role.textContent = user.email;
    const avatar = sidebar.querySelector('.user-avatar');
    if (avatar) avatar.textContent = user.name.split(/\s+/).map(part => part[0]).join('').slice(0, 2).toUpperCase();
    const button = document.createElement('button');
    button.className = 'btn btn-outline btn-sm logout-btn';
    button.type = 'button';
    button.textContent = 'Logout';
    button.addEventListener('click', async () => {
      try { await api('/auth/logout', { method: 'POST' }); window.location.href = 'index.html'; }
      catch (error) { notify(error.message, 'error'); }
    });
    info.appendChild(button);
  }

  function setBackendStatus() {
    const title = document.querySelector('.scheduler-title');
    const subtitle = document.querySelector('.scheduler-sub');
    if (title) title.innerHTML = '<span class="setup-dot"></span>PostgreSQL connected';
    if (subtitle) subtitle.textContent = 'SMS provider not configured';
  }

  function setupAuthPage() {
    const loginForm = byId('login-form');
    const registerForm = byId('register-form');
    const subtitle = byId('form-subtitle');
    if (byId('reg-password')) {
      byId('reg-password').minLength = 12;
      byId('reg-password').maxLength = 128;
      byId('reg-password').placeholder = 'At least 12 characters';
    }
    byId('show-register')?.addEventListener('click', () => {
      loginForm.style.display = 'none';
      registerForm.classList.remove('hidden');
      subtitle.textContent = 'Create Clinic Account';
    });
    byId('show-login')?.addEventListener('click', () => {
      registerForm.classList.add('hidden');
      loginForm.style.display = 'flex';
      subtitle.textContent = 'Admin Login';
    });

    const submitAuth = form => async event => {
      event.preventDefault();
      const register = form.id === 'register-form';
      const button = form.querySelector('[type="submit"]');
      const email = form.querySelector(register ? '#reg-email' : '#login-email').value.trim();
      const password = form.querySelector(register ? '#reg-password' : '#login-password').value;
      const body = { email, password };
      if (register) body.name = byId('reg-name').value.trim();
      setButtonBusy(button, true, register ? 'Creating account...' : 'Signing in...');
      try {
        await api(`/auth/${register ? 'register' : 'login'}`, { method: 'POST', body: JSON.stringify(body) });
        window.location.href = 'dashboard.html';
      } catch (error) {
        notify(error.message, 'error');
        setButtonBusy(button, false);
      }
    };
    loginForm?.addEventListener('submit', submitAuth(loginForm));
    registerForm?.addEventListener('submit', submitAuth(registerForm));
    api('/auth/me').then(() => { window.location.href = 'dashboard.html'; }).catch(() => {});
  }

  async function loadPatients() {
    const body = document.querySelector('#patientTable tbody');
    if (!body) return;
    try {
      const { patients } = await api('/patients');
      if (!patients.length) {
        body.innerHTML = '<tr><td colspan="6">No patients yet. Add a patient to get started.</td></tr>';
        return;
      }
      body.innerHTML = patients.map(patient => `<tr>
        <td><strong>${escapeHtml(patient.name)}</strong></td>
        <td>${escapeHtml(patient.age)}</td>
        <td>${escapeHtml(patient.medications)}</td>
        <td><strong>${patient.adherence}%</strong></td>
        <td><span class="status-badge ${escapeHtml(patient.status.replaceAll(' ', '-'))}"><span class="dot"></span>${escapeHtml(patient.status)}</span></td>
        <td><a href="profile.html?id=${encodeURIComponent(patient.id)}" class="btn btn-primary btn-sm">View</a></td>
      </tr>`).join('');
      applyPatientFilters();
    } catch (error) {
      body.innerHTML = `<tr><td colspan="6">${escapeHtml(error.message)}</td></tr>`;
    }
  }

  function applyPatientFilters() {
    const query = (byId('searchPatients')?.value || '').toLowerCase().trim();
    const status = byId('statusFilter')?.value || '';
    document.querySelectorAll('#patientTable tbody tr').forEach(row => {
      const name = row.querySelector('td:first-child')?.textContent.toLowerCase() || '';
      const rowStatus = row.querySelector('td:nth-child(5)')?.textContent.toLowerCase() || '';
      row.hidden = !name.includes(query) || (status && !rowStatus.includes(status));
    });
  }

  function setupPatientFilters() {
    byId('searchPatients')?.addEventListener('input', applyPatientFilters);
    byId('statusFilter')?.addEventListener('change', applyPatientFilters);
  }

  function addMedicationEntry() {
    const container = byId('medications-container');
    if (!container) return;
    const entry = document.createElement('div');
    entry.className = 'medication-entry';
    entry.innerHTML = `<div class="form-group"><label>Medication Name</label><input type="text" placeholder="e.g. Blood Pressure Medication"></div>
      <div class="form-group"><label>Dosage</label><input type="text" placeholder="e.g. 1 tablet"></div>
      <div class="form-group"><label>Time</label><input type="time" value="08:00"></div>
      <button type="button" class="btn-remove-med" data-remove-med>Remove</button>`;
    container.appendChild(entry);
  }

  function setupAddPatient() {
    byId('addMedicationBtn')?.addEventListener('click', addMedicationEntry);
    byId('medications-container')?.addEventListener('click', event => {
      if (!event.target.matches('[data-remove-med]')) return;
      const entries = document.querySelectorAll('.medication-entry');
      if (entries.length <= 1) return notify('At least one medication is required.', 'error');
      event.target.closest('.medication-entry').remove();
    });

    const form = byId('patientForm');
    form?.addEventListener('submit', async event => {
      event.preventDefault();
      const medications = [...document.querySelectorAll('.medication-entry')].map(entry => {
        const fields = entry.querySelectorAll('.form-group input');
        return { name: fields[0]?.value.trim() || '', dosage: fields[1]?.value.trim() || '', time: fields[2]?.value || '' };
      }).filter(med => med.name && med.dosage && med.time);
      const body = {
        fullName: byId('fullName').value.trim(), age: byId('age').value,
        phone: byId('phone').value.trim(), language: byId('language').value,
        caregiverName: byId('caregiverName').value.trim(),
        caregiverPhone: byId('caregiverPhone').value.trim(),
        caregiverRelation: byId('caregiverRelation').value,
        backupCaregiver: byId('backupCaregiver').value.trim(), medications
      };
      const button = form.querySelector('button[type="submit"]');
      setButtonBusy(button, true, 'Saving...');
      try {
        await api('/patients', { method: 'POST', body: JSON.stringify(body) });
        notify('Patient registered successfully.');
        window.location.href = 'patients.html';
      } catch (error) {
        notify(error.message, 'error');
        setButtonBusy(button, false);
      }
    });
  }

  async function loadProfile() {
    const id = new URLSearchParams(window.location.search).get('id');
    const container = document.querySelector('.profile-content');
    if (!id || !container) return window.location.href = 'patients.html';
    try {
      const { patient } = await api(`/patients/${encodeURIComponent(id)}`);
      const initials = patient.name.split(/\s+/).map(part => part[0]).join('').slice(0, 2).toUpperCase();
      document.querySelector('.profile-avatar').textContent = initials;
      document.querySelector('.profile-info h2').textContent = patient.name;
      document.querySelector('.profile-details').innerHTML = `<span>Age: ${escapeHtml(patient.age)}</span>
        <span>Phone: ${escapeHtml(patient.phone)}</span><span>Primary Caregiver: ${escapeHtml(patient.caregivers.find(c => c.primary)?.name || 'Not assigned')}</span>`;
      document.querySelector('.adherence-number').textContent = `${patient.adherence}%`;
      const badge = document.querySelector('.adherence-card .status-badge');
      const status = patient.dose_count === 0 ? 'No History' : patient.adherence >= 80 ? 'On Track' : patient.adherence >= 50 ? 'Needs Follow-up' : 'High Risk';
      badge.className = `status-badge ${status.toLowerCase().replaceAll(' ', '-')}`;
      badge.innerHTML = `<span class="dot"></span>${status}`;
      document.querySelector('#tab-medications').innerHTML = patient.medications.length
        ? patient.medications.map(med => `<div class="medication-item"><div class="med-info"><span class="med-icon">M</span><div><div class="med-name">${escapeHtml(med.name)}</div><div class="med-time">${escapeHtml(med.time)} - ${escapeHtml(med.dosage)}</div></div></div><div class="dose-actions"><button class="btn btn-success btn-sm" data-dose-status="taken" data-medication-id="${escapeHtml(med.id)}">Record Taken</button><button class="btn btn-outline btn-sm" data-dose-status="missed" data-medication-id="${escapeHtml(med.id)}">Record Missed</button></div></div>`).join('')
        : '<div class="empty-state">No medications are recorded.</div>';
      document.querySelector('#tab-medications').onclick = async event => {
        const button = event.target.closest('[data-dose-status]');
        if (!button) return;
        const [hours, minutes] = patient.medications.find(med => String(med.id) === button.dataset.medicationId).time.split(':').map(Number);
        const scheduledFor = new Date();
        scheduledFor.setHours(hours, minutes, 0, 0);
        setButtonBusy(button, true, 'Saving...');
        try {
          await api(`/patients/${encodeURIComponent(patient.id)}/dose-events`, {
            method: 'POST',
            body: JSON.stringify({ medicationId: button.dataset.medicationId, status: button.dataset.doseStatus, scheduledFor: scheduledFor.toISOString() })
          });
          notify(button.dataset.doseStatus === 'taken' ? 'Dose recorded as taken.' : 'Missed dose recorded; follow-up alert created.', button.dataset.doseStatus === 'taken' ? 'success' : 'error');
          loadProfile();
        } catch (error) { notify(error.message, 'error'); setButtonBusy(button, false); }
      };
      const { events } = await api(`/patients/${encodeURIComponent(patient.id)}/dose-events`);
      document.querySelector('#tab-history').innerHTML = events.length
        ? `<div class="dose-history">${events.map(dose => `<div class="history-day ${dose.status === 'taken' ? 'success' : 'danger'}">${new Date(dose.scheduledFor).toLocaleString()}<br><span class="history-check">${escapeHtml(dose.medicationName)} · ${escapeHtml(dose.status)}</span></div>`).join('')}</div>`
        : '<p class="history-text">Dose history will appear here after a reminder has been recorded.</p>';
      document.querySelector('#tab-caregivers').innerHTML = `<div class="caregiver-grid">${patient.caregivers.map(caregiver => `<div class="caregiver-card"><div class="caregiver-icon">${escapeHtml(caregiver.name[0] || '?')}</div><div class="caregiver-name">${escapeHtml(caregiver.name)}</div><div class="caregiver-role">${escapeHtml(caregiver.relationship)}</div><div class="caregiver-phone">Phone: ${escapeHtml(caregiver.phone || 'Not provided')}</div></div>`).join('')}</div>`;
      const alertBanner = document.querySelector('.alert-banner-text');
      if (patient.open_alerts > 0) alertBanner.textContent = `${patient.open_alerts} open follow-up alert(s)`;
      else alertBanner.parentElement.hidden = true;
      const reminderButton = document.querySelector('.quick-actions .btn-success');
      if (reminderButton) { reminderButton.disabled = true; reminderButton.title = 'Configure an SMS provider before sending reminders.'; }
    } catch (error) {
      container.innerHTML = `<div class="error-state">${escapeHtml(error.message)}<br><br><a href="patients.html" class="btn btn-primary">Back to Patients</a></div>`;
    }
  }

  async function loadDashboard() {
    try {
      const { stats, schedule, activity } = await api('/dashboard');
      const values = [stats.total_patients, stats.active_schedules, stats.confirmed_today, stats.missed_today];
      document.querySelectorAll('.stat-number').forEach((el, index) => { if (values[index] != null) el.textContent = values[index]; });
      const panel = document.querySelector('.schedule-panel .empty-panel');
      if (panel) panel.innerHTML = schedule.length ? schedule.map(item => `<div class="schedule-item"><div><strong>${escapeHtml(item.patient_name)}</strong><span class="schedule-med-count">${escapeHtml(item.medication_name)} · ${escapeHtml(item.dosage)}</span></div><span>${escapeHtml(item.scheduled_time)}</span></div>`).join('') : '<div class="empty-schedule"><i class="fa-regular fa-calendar"></i><p>No medication schedules recorded.</p></div>';
      const activityPanel = document.querySelector('.activity-panel');
      if (activityPanel) activityPanel.innerHTML = `<h2>Recent Activity</h2>${activity.length ? `<div class="activity-list">${activity.map(item => `<div class="activity-item ${item.status === 'taken' ? 'success' : 'warning'}"><span>${escapeHtml(item.patient_name)} · ${escapeHtml(item.medication_name)}: ${escapeHtml(item.status)}</span><span class="activity-time">${new Date(item.scheduled_for).toLocaleString()}</span></div>`).join('')}</div>` : '<p class="no-activity">No dose activity has been recorded.</p>'}`;
      const chip = document.querySelector('.date-chip');
      if (chip) chip.textContent = new Date().toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
    } catch (error) { notify(error.message, 'error'); }
  }

  async function loadAlerts() {
    const container = document.querySelector('.alerts-container');
    if (!container) return;
    try {
      const { alerts } = await api('/alerts');
      container.innerHTML = alerts.length ? alerts.map(alert => `<div class="alert-item ${alert.status === 'open' ? 'priority-high' : ''}"><div class="alert-content"><strong>${escapeHtml(alert.patientName)}</strong><span class="alert-detail">${escapeHtml(alert.message)}</span></div><div class="alert-actions"><span class="status-badge">${escapeHtml(alert.status)}</span></div></div>`).join('') : '<div class="alerts-empty"><div class="empty-bell"><i class="fa-solid fa-bell"></i></div><h2>No alerts</h2><p>Follow-up alerts will appear when missed doses are recorded.</p></div>';
    } catch (error) { container.innerHTML = `<div class="alerts-empty">${escapeHtml(error.message)}</div>`; }
  }

  async function loadSmsLogs() {
    const body = document.querySelector('#smsTable tbody');
    if (!body) return;
    try {
      const { messages } = await api('/sms-logs');
      body.innerHTML = messages.length ? messages.map(message => `<tr><td>${new Date(message.createdAt).toLocaleString()}</td><td>${escapeHtml(message.patientName)}</td><td>${escapeHtml(message.recipient)}</td><td>${escapeHtml(message.message)}</td><td>${escapeHtml(message.status)}</td></tr>`).join('') : '<tr><td colspan="5">No SMS messages have been sent. SMS integration is not configured.</td></tr>';
    } catch (error) { body.innerHTML = `<tr><td colspan="5">${escapeHtml(error.message)}</td></tr>`; }
  }

  document.querySelectorAll('.tab').forEach(tab => tab.addEventListener('click', () => {
    const tabId = tab.getAttribute('data-tab');
    document.querySelectorAll('.tab').forEach(item => item.classList.toggle('active', item === tab));
    document.querySelectorAll('.tab-content').forEach(content => content.classList.toggle('active', content.id === `tab-${tabId}`));
  }));

  if (isLoginPage) return setupAuthPage();

  api('/auth/me').then(({ user }) => {
    attachLogout(user);
    setBackendStatus();
    if (page === 'patients.html') { setupPatientFilters(); loadPatients(); }
    if (page === 'add-patient.html') setupAddPatient();
    if (page === 'profile.html') loadProfile();
    if (page === 'dashboard.html') loadDashboard();
    if (page === 'alerts.html') loadAlerts();
    if (page === 'sms-log.html') loadSmsLogs();
  }).catch(() => { window.location.href = 'index.html'; });
});
