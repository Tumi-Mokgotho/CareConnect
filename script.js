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

  function attachLogout(session) {
    const { user, clinics = [], activeClinicId, activeRole } = session;
    const sidebar = document.querySelector('.sidebar-user');
    const info = sidebar?.querySelector('div:last-child');
    if (!info || info.querySelector('.logout-btn')) return;
    const name = info.querySelector('.user-name');
    const role = info.querySelector('.user-role');
    if (name) name.textContent = user.name;
    if (role) role.textContent = activeRole ? `${activeRole} · ${user.email}` : user.email;
    const avatar = sidebar.querySelector('.user-avatar');
    if (avatar) avatar.textContent = user.name.split(/\s+/).map(part => part[0]).join('').slice(0, 2).toUpperCase();
    if (clinics.length > 1 && !info.querySelector('.clinic-switcher')) {
      const select = document.createElement('select');
      select.className = 'clinic-switcher';
      select.setAttribute('aria-label', 'Active clinic');
      select.innerHTML = clinics.map(clinic => `<option value="${escapeHtml(clinic.id)}" ${String(clinic.id) === String(activeClinicId) ? 'selected' : ''}>${escapeHtml(clinic.name)}</option>`).join('');
      select.addEventListener('change', async () => {
        try {
          await api('/auth/active-clinic', { method: 'POST', body: JSON.stringify({ clinicId: select.value }) });
          window.location.reload();
        } catch (error) { notify(error.message, 'error'); }
      });
      info.insertBefore(select, name || info.firstChild);
    }
    if (['owner', 'admin'].includes(activeRole) && !document.querySelector('.team-nav-link')) {
      const nav = document.querySelector('.nav-menu');
      if (nav) {
        const link = document.createElement('a');
        link.className = `nav-item team-nav-link${page === 'team.html' ? ' active' : ''}`;
        link.href = 'team.html';
        link.innerHTML = '<i class="fa-solid fa-users-gear"></i><span>Team</span>';
        nav.appendChild(link);
      }
    }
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

  function setBackendStatus(session) {
    const title = document.querySelector('.scheduler-title');
    const subtitle = document.querySelector('.scheduler-sub');
    if (title) title.innerHTML = '<span class="setup-dot"></span>PostgreSQL connected';
    if (subtitle) subtitle.textContent = 'Dose scheduler active · SMS provider not configured';
    document.querySelectorAll('.next-check strong').forEach(status => { status.textContent = 'Active'; });
    const activeClinic = session.clinics.find(clinic => String(clinic.id) === String(session.activeClinicId));
    const brandSubtitle = document.querySelector('.brand-subtitle');
    if (activeClinic && brandSubtitle) brandSubtitle.textContent = activeClinic.name;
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
    const invitationToken = new URLSearchParams(window.location.search).get('invite');
    if (byId('reg-clinic-name')) byId('reg-clinic-name').required = !invitationToken;
    if (invitationToken) {
      registerForm.classList.remove('hidden');
      loginForm.style.display = 'none';
      subtitle.textContent = 'Accept Clinic Invitation';
      byId('clinic-name-group').hidden = true;
      const notice = document.createElement('p');
      notice.className = 'page-subtitle';
      notice.textContent = 'Create an account with the email address that received this invitation, or sign in to accept it.';
      registerForm.prepend(notice);
      api(`/clinics/invitation?token=${encodeURIComponent(invitationToken)}`).then(({ invitation }) => {
        notice.textContent = `Invitation to ${invitation.clinicName} for ${invitation.email} as ${invitation.role}. Use that email address to join.`;
      }).catch(error => { notice.textContent = error.message; });
    }
    byId('show-register')?.addEventListener('click', () => {
      loginForm.style.display = 'none';
      registerForm.classList.remove('hidden');
      subtitle.textContent = invitationToken ? 'Accept Clinic Invitation' : 'Create Clinic Account';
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
      if (register) {
        body.name = byId('reg-name').value.trim();
        body.clinicName = byId('reg-clinic-name').value.trim();
        if (invitationToken) body.invitationToken = invitationToken;
      }
      setButtonBusy(button, true, register ? 'Creating account...' : 'Signing in...');
      try {
        await api(`/auth/${register ? 'register' : 'login'}`, { method: 'POST', body: JSON.stringify(body) });
        if (!register && invitationToken) {
          await api('/clinics/invitations/accept', { method: 'POST', body: JSON.stringify({ token: invitationToken }) });
        }
        window.location.href = 'dashboard.html';
      } catch (error) {
        notify(error.message, 'error');
        setButtonBusy(button, false);
      }
    };
    loginForm?.addEventListener('submit', submitAuth(loginForm));
    registerForm?.addEventListener('submit', submitAuth(registerForm));
    api('/auth/me').then(async () => {
      if (invitationToken) await api('/clinics/invitations/accept', { method: 'POST', body: JSON.stringify({ token: invitationToken }) });
      window.location.href = 'dashboard.html';
    }).catch(error => {
      if (invitationToken && error.message !== 'Please sign in to continue.') notify(error.message, 'error');
    });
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

  function addMedicationEntry(medication) {
    const container = byId('medications-container');
    if (!container) return;
    const entry = document.createElement('div');
    entry.className = 'medication-entry';
    if (medication?.id != null) entry.dataset.medicationId = medication.id;
    entry.innerHTML = `<div class="form-group"><label>Medication Name</label><input type="text" required data-medication-name placeholder="e.g. Blood Pressure Medication"></div>
      <div class="form-group"><label>Dosage</label><input type="text" required data-medication-dosage placeholder="e.g. 1 tablet"></div>
      <div class="medication-times"><label>Daily dose times</label><div class="dose-times-list"><div class="dose-time-input"><input type="time" value="08:00" required data-dose-time aria-label="Dose time"><button type="button" data-remove-dose-time disabled aria-label="Remove dose time">&times;</button></div></div><button type="button" class="add-dose-time-btn" data-add-dose-time>Add a dose time</button></div>
      <button type="button" class="btn-remove-med" data-remove-med>Remove</button>`;
    entry.querySelector('[data-medication-name]').value = medication?.name || '';
    entry.querySelector('[data-medication-dosage]').value = medication?.dosage || '';
    const times = medication?.times?.length ? medication.times : [{ time: '08:00' }];
    const timeList = entry.querySelector('.dose-times-list');
    timeList.querySelector('[data-dose-time]').value = times[0].time || '08:00';
    for (const time of times.slice(1)) {
      const timeEntry = document.createElement('div');
      timeEntry.className = 'dose-time-input';
      timeEntry.innerHTML = '<input type="time" required data-dose-time aria-label="Dose time"><button type="button" data-remove-dose-time aria-label="Remove dose time">&times;</button>';
      timeEntry.querySelector('[data-dose-time]').value = time.time;
      timeList.appendChild(timeEntry);
    }
    entry.querySelectorAll('[data-remove-dose-time]').forEach(button => { button.disabled = timeList.children.length === 1; });
    container.appendChild(entry);
  }

  async function setupAddPatient(activeRole) {
    const editId = new URLSearchParams(window.location.search).get('editId');
    const form = byId('patientForm');
    const container = byId('medications-container');
    const cancelButton = byId('cancelPatientForm');
    const title = document.querySelector('.page-title');
    const subtitle = document.querySelector('.page-subtitle');
    const submitButton = form?.querySelector('button[type="submit"]');

    if (editId) {
      if (!/^\d+$/.test(editId) || !['owner', 'admin'].includes(activeRole)) {
        notify('Only clinic owners and admins can edit patient records.', 'error');
        return window.location.href = 'patients.html';
      }
      if (title) title.textContent = 'Edit Patient';
      if (subtitle) subtitle.textContent = 'Update patient details, caregiver contacts, and daily medication times.';
      if (cancelButton) cancelButton.textContent = 'Cancel';
      if (submitButton) submitButton.textContent = 'Save Changes';
      try {
        const { patient } = await api(`/patients/${encodeURIComponent(editId)}`);
        byId('fullName').value = patient.name;
        byId('age').value = patient.age;
        byId('phone').value = patient.phone;
        byId('language').value = patient.language;
        const primary = patient.caregivers.find(caregiver => caregiver.primary);
        const backup = patient.caregivers.find(caregiver => caregiver.relationship === 'Backup caregiver');
        if (primary) {
          byId('caregiverName').value = primary.name;
          byId('caregiverPhone').value = primary.phone || '';
          byId('caregiverRelation').value = primary.relationship;
        }
        if (backup) byId('backupCaregiver').value = backup.name;
        container.innerHTML = '';
        patient.medications.forEach(medication => addMedicationEntry(medication));
      } catch (error) {
        notify(error.message, 'error');
        return window.location.href = 'patients.html';
      }
    }

    byId('addMedicationBtn')?.addEventListener('click', addMedicationEntry);
    byId('medications-container')?.addEventListener('click', event => {
      const addTimeButton = event.target.closest('[data-add-dose-time]');
      if (addTimeButton) {
        const entry = addTimeButton.closest('.medication-entry');
        const list = entry.querySelector('.dose-times-list');
        if (list.children.length >= 8) return notify('A medication can have up to eight daily dose times.', 'error');
        const timeEntry = document.createElement('div');
        timeEntry.className = 'dose-time-input';
        timeEntry.innerHTML = '<input type="time" required data-dose-time aria-label="Dose time"><button type="button" data-remove-dose-time aria-label="Remove dose time">&times;</button>';
        list.appendChild(timeEntry);
        entry.querySelectorAll('[data-remove-dose-time]').forEach(button => { button.disabled = list.children.length === 1; });
        return;
      }
      const removeTimeButton = event.target.closest('[data-remove-dose-time]');
      if (removeTimeButton) {
        const entry = removeTimeButton.closest('.medication-entry');
        const list = entry.querySelector('.dose-times-list');
        if (list.children.length <= 1) return notify('Keep at least one daily dose time.', 'error');
        removeTimeButton.closest('.dose-time-input').remove();
        entry.querySelectorAll('[data-remove-dose-time]').forEach(button => { button.disabled = list.children.length === 1; });
        return;
      }
      if (!event.target.closest('[data-remove-med]')) return;
      const entries = document.querySelectorAll('.medication-entry');
      if (entries.length <= 1) return notify('At least one medication is required.', 'error');
      event.target.closest('.medication-entry').remove();
    });

    cancelButton?.addEventListener('click', () => {
      if (editId) return window.location.href = `profile.html?id=${encodeURIComponent(editId)}`;
      form.reset();
      container.innerHTML = '';
      addMedicationEntry();
    });

    form?.addEventListener('submit', async event => {
      event.preventDefault();
      const medications = [...document.querySelectorAll('.medication-entry')].map(entry => {
        return {
          id: entry.dataset.medicationId || undefined,
          name: entry.querySelector('[data-medication-name]')?.value.trim() || '',
          dosage: entry.querySelector('[data-medication-dosage]')?.value.trim() || '',
          times: [...entry.querySelectorAll('[data-dose-time]')].map(input => input.value).filter(Boolean)
        };
      }).filter(med => med.name && med.dosage);
      if (medications.some(med => new Set(med.times).size !== med.times.length)) {
        return notify('Each daily dose time must be different.', 'error');
      }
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
        await api(editId ? `/patients/${encodeURIComponent(editId)}` : '/patients', {
          method: editId ? 'PUT' : 'POST', body: JSON.stringify(body)
        });
        notify(editId ? 'Patient details updated.' : 'Patient registered successfully.');
        window.location.href = editId ? `profile.html?id=${encodeURIComponent(editId)}` : 'patients.html';
      } catch (error) {
        notify(error.message, 'error');
        setButtonBusy(button, false);
      }
    });
  }

  async function loadProfile(activeRole) {
    const id = new URLSearchParams(window.location.search).get('id');
    const container = document.querySelector('.profile-content');
    if (!id || !container) return window.location.href = 'patients.html';
    try {
      const { patient } = await api(`/patients/${encodeURIComponent(id)}`);
      const editLink = byId('edit-patient-link');
      if (editLink && ['owner', 'admin'].includes(activeRole)) {
        editLink.href = `add-patient.html?editId=${encodeURIComponent(patient.id)}`;
        editLink.hidden = false;
      }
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
        ? patient.medications.map(med => `<div class="medication-item"><div class="med-info"><span class="med-icon">M</span><div><div class="med-name">${escapeHtml(med.name)}</div><div class="med-time">${escapeHtml(med.dosage)} · ${med.times.length} daily dose time(s)</div></div></div><div class="dose-actions">${med.times.map(slot => `<div class="dose-slot"><strong>${escapeHtml(slot.time)}</strong><button class="btn btn-success btn-sm" data-dose-status="taken" data-medication-id="${escapeHtml(med.id)}" data-schedule-time-id="${escapeHtml(slot.id)}">Record Taken</button><button class="btn btn-outline btn-sm" data-dose-status="missed" data-medication-id="${escapeHtml(med.id)}" data-schedule-time-id="${escapeHtml(slot.id)}">Record Missed</button></div>`).join('')}</div></div>`).join('')
        : '<div class="empty-state">No medications are recorded.</div>';
      document.querySelector('#tab-medications').onclick = async event => {
        const button = event.target.closest('[data-dose-status]');
        if (!button) return;
        setButtonBusy(button, true, 'Saving...');
        try {
          await api(`/patients/${encodeURIComponent(patient.id)}/dose-events`, {
            method: 'POST',
            body: JSON.stringify({ medicationId: button.dataset.medicationId, scheduleTimeId: button.dataset.scheduleTimeId, status: button.dataset.doseStatus })
          });
          notify(button.dataset.doseStatus === 'taken' ? 'Dose recorded as taken.' : 'Missed dose recorded; follow-up alert created.', button.dataset.doseStatus === 'taken' ? 'success' : 'error');
          loadProfile();
        } catch (error) { notify(error.message, 'error'); setButtonBusy(button, false); }
      };
      const { events } = await api(`/patients/${encodeURIComponent(patient.id)}/dose-events`);
      document.querySelector('#tab-history').innerHTML = events.length
        ? `<div class="dose-history">${events.map(dose => `<div class="history-day ${dose.status === 'taken' ? 'success' : 'danger'}">${escapeHtml(dose.scheduledLocal || new Date(dose.scheduledFor).toLocaleString())}<br><span class="history-check">${escapeHtml(dose.medicationName)} · ${escapeHtml(dose.status)}</span></div>`).join('')}</div>`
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
      if (activityPanel) activityPanel.innerHTML = `<h2>Recent Activity</h2>${activity.length ? `<div class="activity-list">${activity.map(item => `<div class="activity-item ${item.status === 'taken' ? 'success' : 'warning'}"><span>${escapeHtml(item.patient_name)} · ${escapeHtml(item.medication_name)}: ${escapeHtml(item.status)}</span><span class="activity-time">${escapeHtml(item.scheduled_local)}</span></div>`).join('')}</div>` : '<p class="no-activity">No dose activity has been recorded.</p>'}`;
      const chip = document.querySelector('.date-chip');
      if (chip) chip.textContent = new Date().toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
    } catch (error) { notify(error.message, 'error'); }
  }

  async function loadAlerts() {
    const container = document.querySelector('.alerts-container');
    if (!container) return;

    const tabs = [...document.querySelectorAll('.alert-tab[data-alert-filter]')];
    const render = alerts => {
      const filter = document.querySelector('.alert-tab.active')?.dataset.alertFilter || 'all';
      const visibleAlerts = alerts.filter(alert => filter === 'all' || alert.status === filter);
      if (!visibleAlerts.length) {
        const message = filter === 'open' ? 'No unresolved alerts.' : filter === 'resolved' ? 'No resolved alerts yet.' : 'Follow-up alerts will appear when missed doses are recorded.';
        container.innerHTML = `<div class="alerts-empty"><div class="empty-bell"><i class="fa-solid fa-bell"></i></div><h2>No alerts</h2><p>${escapeHtml(message)}</p></div>`;
        return;
      }

      container.innerHTML = visibleAlerts.map(alert => `<div class="alert-item ${alert.status === 'open' ? 'priority-high' : 'resolved'}"><div class="alert-content"><strong>${escapeHtml(alert.patientName)}</strong><span class="alert-detail">${escapeHtml(alert.message)}</span></div><div class="alert-actions"><span class="status-badge">${escapeHtml(alert.status)}</span>${alert.status === 'open' ? `<button class="alert-resolve-btn" type="button" data-resolve-alert="${escapeHtml(alert.id)}">Mark resolved</button>` : ''}</div></div>`).join('');
    };

    if (!container.dataset.alertActionsBound) {
      tabs.forEach(tab => tab.addEventListener('click', () => {
        tabs.forEach(item => item.classList.toggle('active', item === tab));
        loadAlerts();
      }));
      container.addEventListener('click', async event => {
        const button = event.target.closest('[data-resolve-alert]');
        if (!button) return;
        button.disabled = true;
        button.textContent = 'Saving…';
        try {
          await api(`/alerts/${encodeURIComponent(button.dataset.resolveAlert)}/resolve`, { method: 'PATCH' });
          notify('Alert marked resolved.');
          await loadAlerts();
        } catch (error) {
          notify(error.message, 'error');
          button.disabled = false;
          button.textContent = 'Mark resolved';
        }
      });
      container.dataset.alertActionsBound = 'true';
    }

    try {
      const { alerts } = await api('/alerts');
      render(alerts);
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

  async function loadTeam(activeRole) {
    const membersBody = document.querySelector('#team-members-table tbody');
    const invitesBody = document.querySelector('#team-invitations-table tbody');
    if (!membersBody || !invitesBody) return;
    const form = byId('invite-form');
    const reminderSettingsCard = byId('clinic-reminder-settings-card');
    const reminderSettingsForm = byId('clinic-reminder-settings-form');
    if (!['owner', 'admin'].includes(activeRole)) {
      membersBody.innerHTML = '<tr><td colspan="4">Only clinic owners and admins can view team management.</td></tr>';
      invitesBody.innerHTML = '<tr><td colspan="3">You do not have permission to view invitations.</td></tr>';
      if (form) form.hidden = true;
      if (reminderSettingsCard) reminderSettingsCard.hidden = true;
      return;
    }
    try {
      const [{ members }, { invitations }, { settings }] = await Promise.all([
        api('/clinics/members'), api('/clinics/invitations'), api('/clinics/settings')
      ]);
      membersBody.innerHTML = members.length ? members.map(member => `<tr><td>${escapeHtml(member.name)}</td><td>${escapeHtml(member.email)}</td><td>${escapeHtml(member.role)}</td><td>${new Date(member.joinedAt).toLocaleDateString()}</td></tr>`).join('') : '<tr><td colspan="4">No members are listed.</td></tr>';
      invitesBody.innerHTML = invitations.length ? invitations.map(invite => `<tr><td>${escapeHtml(invite.email)}</td><td>${escapeHtml(invite.role)}</td><td>${new Date(invite.expiresAt).toLocaleString()}</td></tr>`).join('') : '<tr><td colspan="3">No pending invitations.</td></tr>';
      byId('clinic-time-zone').value = settings.timeZone;
      byId('missed-dose-grace').value = settings.missedDoseGraceMinutes;
    } catch (error) {
      membersBody.innerHTML = `<tr><td colspan="4">${escapeHtml(error.message)}</td></tr>`;
      invitesBody.innerHTML = `<tr><td colspan="3">${escapeHtml(error.message)}</td></tr>`;
      if (form) form.hidden = true;
      return;
    }
    reminderSettingsForm?.addEventListener('submit', async event => {
      event.preventDefault();
      const button = reminderSettingsForm.querySelector('[type="submit"]');
      setButtonBusy(button, true, 'Saving...');
      try {
        await api('/clinics/settings', {
          method: 'PATCH',
          body: JSON.stringify({
            timeZone: byId('clinic-time-zone').value.trim(),
            missedDoseGraceMinutes: Number(byId('missed-dose-grace').value)
          })
        });
        notify('Dose follow-up settings saved.');
      } catch (error) { notify(error.message, 'error'); }
      finally { setButtonBusy(button, false); }
    });
    const roleSelect = byId('invite-role');
    if (activeRole === 'admin' && roleSelect) roleSelect.querySelector('option[value="admin"]')?.remove();
    form?.addEventListener('submit', async event => {
      event.preventDefault();
      const button = form.querySelector('[type="submit"]');
      setButtonBusy(button, true, 'Creating...');
      try {
        const result = await api('/clinics/invitations', { method: 'POST', body: JSON.stringify({ email: byId('invite-email').value.trim(), role: roleSelect?.value || 'staff' }) });
        byId('invite-link').value = result.inviteUrl;
        byId('invite-result').hidden = false;
        form.reset();
        notify('Invitation link created. Share it directly with the invited person.');
        const refreshed = await api('/clinics/invitations');
        invitesBody.innerHTML = refreshed.invitations.length ? refreshed.invitations.map(invite => `<tr><td>${escapeHtml(invite.email)}</td><td>${escapeHtml(invite.role)}</td><td>${new Date(invite.expiresAt).toLocaleString()}</td></tr>`).join('') : '<tr><td colspan="3">No pending invitations.</td></tr>';
      } catch (error) { notify(error.message, 'error'); }
      finally { setButtonBusy(button, false); }
    });
    byId('copy-invite-link')?.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(byId('invite-link').value); notify('Invitation link copied.'); }
      catch { byId('invite-link').select(); notify('Select and copy the invitation link.', 'error'); }
    });
  }

  document.querySelectorAll('.tab').forEach(tab => tab.addEventListener('click', () => {
    const tabId = tab.getAttribute('data-tab');
    document.querySelectorAll('.tab').forEach(item => item.classList.toggle('active', item === tab));
    document.querySelectorAll('.tab-content').forEach(content => content.classList.toggle('active', content.id === `tab-${tabId}`));
  }));

  if (isLoginPage) return setupAuthPage();

  api('/auth/me').then(session => {
    attachLogout(session);
    setBackendStatus(session);
    if (page === 'patients.html') { setupPatientFilters(); loadPatients(); }
    if (page === 'add-patient.html') setupAddPatient(session.activeRole);
    if (page === 'profile.html') loadProfile(session.activeRole);
    if (page === 'dashboard.html') loadDashboard();
    if (page === 'alerts.html') loadAlerts();
    if (page === 'sms-log.html') loadSmsLogs();
    if (page === 'team.html') loadTeam(session.activeRole);
  }).catch(() => { window.location.href = 'index.html'; });
});
