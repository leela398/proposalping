(function () {
  function setupCopyButtons() {
    document.querySelectorAll('[data-copy-target]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var targetId = btn.getAttribute('data-copy-target');
        var el = targetId ? document.getElementById(targetId) : null;
        var text = el ? (el.value !== undefined ? el.value : el.textContent) : '';
        if (!text) return;

        var original = btn.textContent;
        function markCopied() {
          btn.textContent = 'Copied!';
          setTimeout(function () {
            btn.textContent = original;
          }, 1800);
        }

        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(markCopied).catch(function () {
            if (el && el.select) {
              el.select();
              document.execCommand('copy');
              markCopied();
            }
          });
        } else if (el && el.select) {
          el.select();
          document.execCommand('copy');
          markCopied();
        }
      });
    });
  }

  function setupConfirmForms() {
    document.querySelectorAll('[data-confirm]').forEach(function (form) {
      form.addEventListener('submit', function (e) {
        var msg = form.getAttribute('data-confirm') || 'Are you sure?';
        if (!window.confirm(msg)) {
          e.preventDefault();
        }
      });
    });
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatInline(escaped) {
    return escaped
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\*([^*]+)\*/g, '<em>$1</em>');
  }

  function renderSafeMarkdown(raw) {
    var escaped = escapeHtml(raw).replace(/\r\n/g, '\n');
    var lines = escaped.split('\n');
    var out = [];
    var inList = false;

    function closeList() {
      if (inList) {
        out.push('</ul>');
        inList = false;
      }
    }

    for (var i = 0; i < lines.length; i++) {
      var trimmed = lines[i].trim();
      if (!trimmed) {
        closeList();
        continue;
      }
      if (trimmed.indexOf('### ') === 0) {
        closeList();
        out.push('<h4>' + formatInline(trimmed.slice(4)) + '</h4>');
      } else if (trimmed.indexOf('## ') === 0) {
        closeList();
        out.push('<h3>' + formatInline(trimmed.slice(3)) + '</h3>');
      } else if (trimmed.indexOf('# ') === 0) {
        closeList();
        out.push('<h2>' + formatInline(trimmed.slice(2)) + '</h2>');
      } else if (/^[-*]\s+/.test(trimmed)) {
        if (!inList) {
          out.push('<ul>');
          inList = true;
        }
        out.push('<li>' + formatInline(trimmed.replace(/^[-*]\s+/, '')) + '</li>');
      } else {
        closeList();
        out.push('<p>' + formatInline(trimmed) + '</p>');
      }
    }
    closeList();
    return out.join('\n') || '<p class="muted">—</p>';
  }

  function formatMoney(amount, currency) {
    var num = Number(amount);
    if (Number.isNaN(num)) num = 0;
    var code = (currency || 'INR').toUpperCase();
    var locale = code === 'INR' ? 'en-IN' : 'en-US';
    try {
      return new Intl.NumberFormat(locale, {
        style: 'currency',
        currency: code,
        maximumFractionDigits: num % 1 === 0 ? 0 : 2,
      }).format(num);
    } catch (e) {
      return code + ' ' + num;
    }
  }

  function setupLivePreview() {
    var form = document.getElementById('proposal-edit-form');
    if (!form) return;

    var fields = [
      'title',
      'client_name',
      'intro',
      'scope',
      'deliverables',
      'price_amount',
      'currency',
      'timeline',
      'terms',
    ];

    function updatePreview() {
      var titleEl = document.getElementById('preview-title');
      var clientEl = document.getElementById('preview-client');
      var priceEl = document.getElementById('preview-price');
      var timelineEl = document.getElementById('preview-timeline');
      var introEl = document.getElementById('preview-intro');
      var scopeEl = document.getElementById('preview-scope');
      var deliverablesEl = document.getElementById('preview-deliverables');
      var termsEl = document.getElementById('preview-terms');

      var getVal = function (name) {
        var input = form.querySelector('[name="' + name + '"]');
        return input ? input.value : '';
      };

      if (titleEl) titleEl.textContent = getVal('title') || 'Untitled Proposal';
      if (clientEl) clientEl.textContent = getVal('client_name') || '—';
      if (priceEl) priceEl.textContent = formatMoney(getVal('price_amount'), getVal('currency'));
      if (timelineEl) timelineEl.textContent = getVal('timeline') || '—';
      if (introEl) introEl.innerHTML = renderSafeMarkdown(getVal('intro'));
      if (scopeEl) scopeEl.innerHTML = renderSafeMarkdown(getVal('scope'));
      if (deliverablesEl) deliverablesEl.innerHTML = renderSafeMarkdown(getVal('deliverables'));
      if (termsEl) termsEl.innerHTML = renderSafeMarkdown(getVal('terms'));
    }

    fields.forEach(function (name) {
      var input = form.querySelector('[name="' + name + '"]');
      if (input) {
        input.addEventListener('input', updatePreview);
      }
    });
  }

  function setupPrintButtons() {
    document.querySelectorAll('[data-print-page]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        window.print();
      });
    });
  }

  setupCopyButtons();
  setupConfirmForms();
  setupLivePreview();
  setupPrintButtons();
})();
