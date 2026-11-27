/* ==========================================================================
   VolunteerHub - core/api.js
   Thin fetch wrapper around the REST API (SPEC section 3 / 7).

   Usage (paths are relative to /api, responses are unwrapped to `data`):
     const opps = await VH.api.get('/opportunities', { page: 1, limit: 12 });
     await VH.api.post('/applications', { opportunityId, message });
     await VH.api.put('/users/me', body);   await VH.api.patch('/applications/ID/cancel');
     await VH.api.del('/notifications/ID');
   Every method takes an optional trailing options object:
     { silent401: true }   do not sign out / redirect when the API answers 401
   Failures throw VH.ApiError { status, code, message, details }.
   Network failures throw ApiError with code 'NETWORK_ERROR' (status 0).
   Query params that are null / undefined / '' are skipped.
   ========================================================================== */
(function () {
  'use strict';

  var VH = (window.VH = window.VH || {});

  function ApiError(status, code, message, details) {
    this.name = 'ApiError';
    this.status = status;
    this.code = code || 'ERROR';
    this.message = message || 'Something went wrong.';
    this.details = details || null;
    if (Error.captureStackTrace) Error.captureStackTrace(this, ApiError);
  }
  ApiError.prototype = Object.create(Error.prototype);
  ApiError.prototype.constructor = ApiError;
  VH.ApiError = ApiError;

  async function accessToken() {
    await VH.ready;
    if (!VH.supabase) return null;
    try {
      var r = await VH.supabase.auth.getSession();
      return (r && r.data && r.data.session && r.data.session.access_token) || null;
    } catch (e) { return null; }
  }

  function buildQuery(params) {
    if (!params) return '';
    var sp = new URLSearchParams();
    Object.keys(params).forEach(function (k) {
      var v = params[k];
      if (v === null || v === undefined || v === '') return;
      sp.append(k, String(v));
    });
    var s = sp.toString();
    return s ? '?' + s : '';
  }

  var redirecting = false;
  async function handleUnauthorized() {
    if (redirecting) return;
    redirecting = true;
    try { if (VH.supabase) await VH.supabase.auth.signOut(); } catch (e) { /* ignore */ }
    var here = window.location.pathname + window.location.search + window.location.hash;
    if (!/\/(login|register)\.html/.test(window.location.pathname)) {
      window.location.replace('/login.html?next=' + encodeURIComponent(here));
    } else redirecting = false;
  }

  async function request(method, path, body, query, opts) {
    opts = opts || {};
    var url = '/api' + (path.charAt(0) === '/' ? path : '/' + path) + buildQuery(query);
    var headers = { Accept: 'application/json' };
    var token = await accessToken();
    if (token) headers.Authorization = 'Bearer ' + token;
    var init = { method: method, headers: headers };
    if (body !== undefined && body !== null && method !== 'GET') {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }

    var res;
    try {
      res = await fetch(url, init);
    } catch (e) {
      throw new ApiError(0, 'NETWORK_ERROR', 'Cannot reach the server. Check your connection and try again.');
    }

    var payload = null;
    if (res.status !== 204) {
      try { payload = await res.json(); } catch (e) { payload = null; }
    }

    if (res.ok && (!payload || payload.success !== false)) {
      return payload && Object.prototype.hasOwnProperty.call(payload, 'data') ? payload.data : payload;
    }

    var err = (payload && payload.error) || {};
    var apiErr = new ApiError(res.status, err.code || (res.status === 401 ? 'UNAUTHORIZED' : 'SERVER_ERROR'), err.message || res.statusText || 'Request failed.', err.details);
    if (res.status === 401 && !opts.silent401) {
      await handleUnauthorized();
    }
    throw apiErr;
  }

  VH.api = {
    get: function (path, params, opts) { return request('GET', path, null, params, opts); },
    post: function (path, body, opts) { return request('POST', path, body === undefined ? {} : body, null, opts); },
    put: function (path, body, opts) { return request('PUT', path, body === undefined ? {} : body, null, opts); },
    patch: function (path, body, opts) { return request('PATCH', path, body === undefined ? {} : body, null, opts); },
    del: function (path, opts) { return request('DELETE', path, null, null, opts); }
  };
})();
