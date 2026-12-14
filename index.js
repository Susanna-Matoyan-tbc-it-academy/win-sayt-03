/* =====================================================
   СВАДЕБНОЕ ПРИГЛАШЕНИЕ — script.js
   ===================================================== */
(() => {
  'use strict';

  /* ---------- НАСТРОЙКИ (меняйте здесь) ---------- */
  const CONFIG = {
    // Дата и время начала свадьбы: ГГГГ-ММ-ДДTЧЧ:ММ:СС
    weddingDate: '2035-08-08T16:00:00',

    // Максимум гостей в анкете
    maxGuests: 10,

    // Куда отправлять анкету (Formspree, свой сервер и т. п.).
    // Пусто = анкета только показывает «Спасибо», ничего не отправляя.
    formEndpoint: ''
  };

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

  // index.html?slots — подсветить пустые места под ваши SVG
  if (/[?&]slots\b/.test(window.location.search)) document.documentElement.classList.add('show-slots');

  /* =====================================================
     1. ЗАГЛУШКИ: если файла картинки нет — показываем рамку
     ===================================================== */
  $$('img').forEach((img) => {
    const src = img.getAttribute('src');
    if (!src) return;
    const probe = new Image();
    probe.onerror = () => {
      img.style.display = 'none';
      if (img.parentElement) img.parentElement.classList.add('is-empty');
    };
    probe.src = src;
  });

  /* =====================================================
     2. ПОЯВЛЕНИЕ БЛОКОВ ПРИ СКРОЛЛЕ
     ===================================================== */
  const revealTargets = $$('.reveal');
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-in');
        io.unobserve(entry.target);
      });
    }, { threshold: 0.15, rootMargin: '0px 0px -6% 0px' });

    revealTargets.forEach((el, i) => {
      // лёгкая «лесенка» для соседних карточек палитры
      if (el.classList.contains('swatch')) el.style.transitionDelay = `${(i % 5) * 70}ms`;
      io.observe(el);
    });
  } else {
    revealTargets.forEach((el) => el.classList.add('is-in'));
  }

  /* =====================================================
     3. ОБРАТНЫЙ ОТСЧЁТ
     ===================================================== */
  const target = new Date(CONFIG.weddingDate).getTime();

  const units = {
    days:    { num: $('#cd-days'),    label: $('#cd-days-l'),    forms: ['day', 'days'] },
    hours:   { num: $('#cd-hours'),   label: $('#cd-hours-l'),   forms: ['hour', 'hours'] },
    minutes: { num: $('#cd-minutes'), label: $('#cd-minutes-l'), forms: ['minute', 'minutes'] },
    seconds: { num: $('#cd-seconds'), label: $('#cd-seconds-l'), forms: ['second', 'seconds'] }
  };

  const plural = (n, forms) => (n === 1 ? forms[0] : forms[1]);

  const setUnit = (key, value, pad) => {
    const u = units[key];
    if (!u || !u.num) return;
    const text = pad ? String(value).padStart(2, '0') : String(value);
    if (u.num.textContent !== text) {
      u.num.textContent = text;
      u.num.classList.remove('tick');
      void u.num.offsetWidth;            // перезапуск анимации
      u.num.classList.add('tick');
    }
    if (u.label) u.label.textContent = plural(value, u.forms);
  };

  const updateCountdown = () => {
    let diff = Math.max(0, target - Date.now());
    if (Number.isNaN(diff)) diff = 0;

    const days = Math.floor(diff / 86400000); diff -= days * 86400000;
    const hours = Math.floor(diff / 3600000); diff -= hours * 3600000;
    const minutes = Math.floor(diff / 60000); diff -= minutes * 60000;
    const seconds = Math.floor(diff / 1000);

    setUnit('days', days, false);
    setUnit('hours', hours, true);
    setUnit('minutes', minutes, true);
    setUnit('seconds', seconds, true);
  };

  updateCountdown();
  setInterval(updateCountdown, 1000);

  /* =====================================================
     4. ТАЙМЛАЙН: линия «прорисовывается» при появлении
     ===================================================== */
  // класс .is-in добавляет общий observer выше (у ol есть .reveal)

  /* =====================================================
     5. АНКЕТА
     ===================================================== */
  const form = $('#rsvp-form');
  if (!form) return;

  const nameInput = $('#guest-name');
  const nameError = $('#name-error');
  const formError = $('#form-error');
  const guestsInput = $('#guests-count');
  const guestsField = $('#guests-field');
  const submitBtn = $('#rsvp-submit');
  const done = $('#rsvp-done');
  const doneTitle = $('#done-title');
  const doneText = $('#done-text');

  // счётчик гостей
  const getGuests = () => parseInt(guestsInput.value, 10) || 1;
  $$('.stepper__btn', form).forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = getGuests() + Number(btn.dataset.step);
      guestsInput.value = Math.min(CONFIG.maxGuests, Math.max(1, next));
    });
  });

  // «нет» — количество гостей не нужно
  $$('input[name="attending"]', form).forEach((radio) => {
    radio.addEventListener('change', () => {
      const attending = $('input[name="attending"]:checked', form).value === 'yes';
      guestsField.classList.toggle('is-off', !attending);
    });
  });

  nameInput.addEventListener('input', () => {
    nameInput.classList.remove('is-invalid');
    nameError.hidden = true;
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    formError.hidden = true;

    const name = nameInput.value.trim();
    if (!name) {
      nameInput.classList.add('is-invalid');
      nameError.hidden = false;
      nameInput.focus();
      return;
    }

    const attending = $('input[name="attending"]:checked', form).value === 'yes';
    const payload = {
      name,
      attending: attending ? 'yes' : 'no',
      guests: attending ? getGuests() : 0,
      sentAt: new Date().toISOString()
    };

    submitBtn.disabled = true;

    try {
      if (CONFIG.formEndpoint) {
        const res = await fetch(CONFIG.formEndpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
          body: JSON.stringify(payload)
        });
        if (!res.ok) throw new Error('bad response');
      } else {
        console.info('RSVP (sending not configured):', payload);
      }
    } catch (err) {
      formError.textContent = 'Could not send your reply. Check your connection and press “Confirm” again.';
      formError.hidden = false;
      submitBtn.disabled = false;
      return;
    }

    // успех
    doneTitle.textContent = attending ? 'Thank you!' : 'Thank you for replying';
    doneText.textContent = attending
      ? `${name}, we can’t wait to see you.`
      : `${name}, we will miss you.`;
    form.hidden = true;
    done.hidden = false;
  });
})();