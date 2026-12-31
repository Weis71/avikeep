// Hosts Cloudflare Turnstile for the AVIkeep sign-in page.
//
// Served by the backend (internal/captchaframe) next to a page with its own
// Content-Security-Policy; the sign-in page shows that page in a frame. This
// script loads Turnstile, shows the widget, and tells the page that framed it
// about the token. It answers only to that page: messages go to this origin
// alone, and the only message it reads is "reset", from its parent window on
// this origin.
(function () {
  'use strict';

  var TAG = 'avikeep-captcha';
  var TURNSTILE = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=avikeepTurnstileLoaded';
  var LOAD_TIMEOUT_MS = 20000;
  // The sign-in page's languages as Turnstile names them.
  var LANGUAGES = ['en', 'fr', 'es', 'de', 'it', 'pt-br', 'ru', 'tr'];

  var box = document.getElementById('avikeep-turnstile');
  var query = new URLSearchParams(window.location.search);
  var theme = query.get('theme') === 'light' ? 'light' : 'dark';
  var size = query.get('size') === 'compact' ? 'compact' : 'normal';
  var language = LANGUAGES.indexOf(query.get('lang')) >= 0 ? query.get('lang') : 'auto';
  var widgetId = null;
  var loaded = false;

  function send(type, extra) {
    var message = { source: TAG, type: type };
    if (extra) {
      for (var key in extra) {
        if (Object.prototype.hasOwnProperty.call(extra, key)) message[key] = extra[key];
      }
    }
    window.parent.postMessage(message, window.location.origin);
  }

  function fail(code) {
    send('error', { code: String(code || 'unknown') });
  }

  window.avikeepTurnstileLoaded = function () {
    loaded = true;
    try {
      widgetId = window.turnstile.render(box, {
        sitekey: box.getAttribute('data-sitekey'),
        theme: theme,
        size: size,
        language: language,
        // The token travels by message, not in a form field.
        'response-field': false,
        callback: function (token) { send('token', { token: String(token) }); },
        'expired-callback': function () { send('expired'); },
        'timeout-callback': function () { send('expired'); },
        'error-callback': function (code) {
          fail(code || 'widget');
          return true;
        },
        'unsupported-callback': function () { fail('unsupported'); }
      });
      if (widgetId === undefined || widgetId === null) {
        fail('render');
        return;
      }
      send('ready');
    } catch (e) {
      fail('render');
    }
  };

  // A token is good for one sign-in attempt. After an attempt the page asks
  // for a new one.
  window.addEventListener('message', function (event) {
    if (event.origin !== window.location.origin || event.source !== window.parent) return;
    var data = event.data;
    if (!data || data.source !== TAG || data.type !== 'reset') return;
    if (widgetId === null || !window.turnstile) return;
    try {
      window.turnstile.reset(widgetId);
    } catch (e) {
      fail('reset');
    }
  });

  var script = document.createElement('script');
  script.src = TURNSTILE;
  script.async = true;
  script.onerror = function () { fail('load'); };
  document.head.appendChild(script);
  window.setTimeout(function () {
    if (!loaded) fail('load-timeout');
  }, LOAD_TIMEOUT_MS);
})();
