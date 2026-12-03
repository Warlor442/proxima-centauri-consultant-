/* ==========================================================================
   Proxima Centauri Consultant — Frontend App & Live Query Engine
   ========================================================================== */

(function () {
  'use strict';

  const WHATSAPP_NUMBER = '919844048393';
  const SUPPORT_EMAIL = 'support@proximacentauri.in';

  document.documentElement.classList.add('js-ready');

  /* ---------- Sticky Header ---------- */
  const header = document.querySelector('.site-header');
  function updateHeader() {
    if (!header) return;
    header.classList.toggle('scrolled', window.scrollY > 16);
  }
  window.addEventListener('scroll', updateHeader, { passive: true });
  updateHeader();

  /* ---------- Mobile Drawer ---------- */
  const drawerOpenBtns = document.querySelectorAll('[data-drawer-open]');
  const drawerCloseBtns = document.querySelectorAll('[data-drawer-close]');
  function closeDrawer() {
    document.body.classList.remove('drawer-open');
  }
  drawerOpenBtns.forEach((btn) =>
    btn.addEventListener('click', () => document.body.classList.add('drawer-open'))
  );
  drawerCloseBtns.forEach((btn) => btn.addEventListener('click', closeDrawer));

  /* ---------- Scroll Reveal ---------- */
  const revealEls = document.querySelectorAll('.reveal');
  if ('IntersectionObserver' in window && revealEls.length) {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.1, rootMargin: '0px 0px -30px 0px' }
    );
    revealEls.forEach((el) => observer.observe(el));
  } else {
    revealEls.forEach((el) => el.classList.add('is-visible'));
  }

  /* ---------- Services Category Filter ---------- */
  const filterButtons = document.querySelectorAll('[data-filter]');
  const serviceCards = document.querySelectorAll('[data-category]');
  if (filterButtons.length && serviceCards.length) {
    filterButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const filter = btn.getAttribute('data-filter');
        filterButtons.forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');

        serviceCards.forEach((card) => {
          const cats = (card.getAttribute('data-category') || '').split(/\s+/);
          const show = filter === 'all' || cats.includes(filter);
          card.classList.toggle('is-hidden', !show);
        });
      });
    });
  }

  /* ---------- Quick Query Modal ---------- */
  const modal = document.getElementById('queryModal');
  const modalCloseBtns = document.querySelectorAll('[data-modal-close]');

  function openQueryModal(preselectedService) {
    if (!modal) return;
    if (preselectedService) {
      const select = modal.querySelector('select[name="service"]');
      if (select) selectOptionByValue(select, preselectedService);
    }
    modal.classList.add('open');
    modal.setAttribute('aria-hidden', 'false');
    const firstInput = modal.querySelector('input[name="name"]');
    if (firstInput) setTimeout(() => firstInput.focus(), 120);
  }

  function closeQueryModal() {
    if (!modal) return;
    modal.classList.remove('open');
    modal.setAttribute('aria-hidden', 'true');
  }

  function selectOptionByValue(select, value) {
    const options = Array.from(select.options);
    const match = options.find(
      (opt) => opt.value.toLowerCase() === value.toLowerCase() || opt.text.toLowerCase().includes(value.toLowerCase())
    );
    if (match) select.value = match.value;
  }

  document.querySelectorAll('[data-open-query]').forEach((trigger) => {
    trigger.addEventListener('click', (e) => {
      const service = trigger.getAttribute('data-service') || '';
      if (modal) {
        e.preventDefault();
        openQueryModal(service);
      } else {
        const inlineSelect = document.querySelector('[data-query-form] select[name="service"]');
        if (inlineSelect && service) selectOptionByValue(inlineSelect, service);
      }
    });
  });

  modalCloseBtns.forEach((btn) => btn.addEventListener('click', closeQueryModal));
  if (modal) {
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeQueryModal();
    });
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeDrawer();
      closeQueryModal();
    }
  });

  /* ---------- Build WhatsApp & Mailto URLs ---------- */
  function buildWhatsAppUrl(data) {
    const lines = [
      'Hello Proxima Centauri Consultant,',
      `Name: ${data.name}`,
      `Email: ${data.email}`,
      `Phone: ${data.phone}`,
      `Service: ${data.service}`,
      data.contactPreference ? `Preferred Mode: ${data.contactPreference}` : '',
      `Query: ${data.message}`
    ].filter(Boolean);
    return `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(lines.join('\n'))}`;
  }

  function buildMailtoUrl(data) {
    const subject = `Website Query: ${data.service} — ${data.name}`;
    const body = [
      `Name: ${data.name}`,
      `Email: ${data.email}`,
      `Phone: ${data.phone}`,
      `Service: ${data.service}`,
      `Preferred Contact: ${data.contactPreference || 'Any'}`,
      '',
      'Message:',
      data.message
    ].join('\n');
    return `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  }

  /* ---------- Live Query Form Submission ---------- */
  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function validateForm(form) {
    let valid = true;
    const fields = ['name', 'email', 'phone', 'service', 'message'];
    fields.forEach((fieldName) => {
      const el = form.querySelector(`[name="${fieldName}"]`);
      if (!el) return;
      el.classList.remove('is-invalid');
      const val = el.value.trim();
      let fieldOk = val.length > 0;
      if (fieldName === 'email') {
        fieldOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val);
      } else if (fieldName === 'phone') {
        fieldOk = val.replace(/\D/g, '').length >= 7;
      }
      if (!fieldOk) {
        el.classList.add('is-invalid');
        valid = false;
      }
    });
    return valid;
  }

  document.querySelectorAll('[data-query-form]').forEach((form) => {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const statusBox = form.querySelector('.form-status');
      const submitBtn = form.querySelector('button[type="submit"]');

      const clearStatus = () => {
        if (!statusBox) return;
        statusBox.className = 'form-status';
        statusBox.innerHTML = '';
      };

      if (!validateForm(form)) {
        if (statusBox) {
          statusBox.className = 'form-status show error';
          statusBox.innerHTML = '<strong>Please check your details:</strong> Fill in all required fields with a valid email and phone number.';
        }
        return;
      }

      const payload = {
        name: form.querySelector('[name="name"]')?.value.trim() || '',
        email: form.querySelector('[name="email"]')?.value.trim() || '',
        phone: form.querySelector('[name="phone"]')?.value.trim() || '',
        service: form.querySelector('[name="service"]')?.value.trim() || 'General Consultation',
        contactPreference: form.querySelector('[name="contactPreference"]')?.value.trim() || 'Phone Call',
        message: form.querySelector('[name="message"]')?.value.trim() || '',
        sourcePage: window.location.pathname.split('/').pop() || 'index.html',
        website: form.querySelector('[name="website"]')?.value.trim() || ''
      };

      const originalBtnHtml = submitBtn ? submitBtn.innerHTML : '';
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Sending Live Query...';
      }
      clearStatus();

      try {
        const response = await fetch('/api/inquiries', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });

        const result = await response.json().catch(() => ({}));
        if (!response.ok || !result.ok) {
          throw new Error(result.error || 'Could not submit inquiry right now.');
        }

        const waUrl = buildWhatsAppUrl(payload);
        if (statusBox) {
          statusBox.className = 'form-status show success';
          statusBox.innerHTML = `
            <div style="display:flex; flex-direction:column; gap:10px;">
              <div>
                <strong><i class="fas fa-check-circle"></i> Query Received!</strong>
                Reference ID: <code>${escapeHtml(result.referenceId || 'LIVE')}</code>
              </div>
              <div>
                Thank you, <strong>${escapeHtml(payload.name)}</strong>. Our advisory desk has received your query regarding
                <strong>${escapeHtml(payload.service)}</strong> and will reach out shortly via ${escapeHtml(payload.contactPreference)}.
              </div>
              <div style="display:flex; flex-wrap:wrap; gap:8px;">
                <a class="btn btn-whatsapp btn-sm" target="_blank" rel="noopener noreferrer" href="${waUrl}">
                  <i class="fab fa-whatsapp"></i> Also Message on WhatsApp
                </a>
              </div>
            </div>
          `;
        }
        form.reset();
      } catch (err) {
        const waUrl = buildWhatsAppUrl(payload);
        const mailUrl = buildMailtoUrl(payload);
        const isStaticPreview = window.location.protocol === 'file:';
        if (statusBox) {
          statusBox.className = 'form-status show error';
          statusBox.innerHTML = `
            <div style="display:flex; flex-direction:column; gap:10px;">
              <div>
                <strong><i class="fas fa-exclamation-triangle"></i> ${isStaticPreview ? 'Backend server not running (file preview mode).' : escapeHtml(err.message)}</strong>
              </div>
              <div>
                ${isStaticPreview
                  ? 'Start the Node.js server (<code>npm start</code>) to send live API/email queries, or send your query instantly via WhatsApp or Email below:'
                  : 'You can try again or send your query directly right now via WhatsApp or Email:'}
              </div>
              <div style="display:flex; flex-wrap:wrap; gap:8px;">
                <a class="btn btn-whatsapp btn-sm" target="_blank" rel="noopener noreferrer" href="${waUrl}">
                  <i class="fab fa-whatsapp"></i> Send via WhatsApp
                </a>
                <a class="btn btn-navy btn-sm" href="${mailUrl}">
                  <i class="fas fa-envelope"></i> Send via Email App
                </a>
              </div>
            </div>
          `;
        }
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.innerHTML = originalBtnHtml;
        }
      }
    });
  });
})();
