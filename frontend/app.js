(() => {
  const USER_KEY = 'user';
  const THEME_KEY = 'theme';
  const SERVICES_KEY = 'shhub_services';
  const USERS_INDEX_KEY = 'shhub_users_index';
  const REVIEWS_KEY = 'shhub_reviews';
  const HIDDEN_DEMO_SERVICES_KEY = 'shhub_hidden_demo_services';
  const HIDDEN_DEMO_REVIEWS_KEY = 'shhub_hidden_demo_reviews';
  const FAVORITES_KEY = 'shhub_favorites';
  const API_BASE_KEY = 'shhub_api_base_url';
  const GOOGLE_CLIENT_KEY = 'shhub_google_client_id';
  const API_REQUEST_TIMEOUT_MS = 8000;
  const PUBLIC_API_CACHE_PREFIX = 'shhub_public_api_cache:';
  const PUBLIC_API_CACHE_TTL_MS = 45 * 1000;
  const PENDING_TOAST_KEY = 'shhub_pending_toast';
  const ADMIN_EMAILS = [];
  const apiPendingRequests = new Map();

  // ========== Centralized Error Handling Utilities ==========
  // Map of technical error message substrings to user-friendly messages.
  const ERROR_MESSAGE_MAP = [
    { match: /failed to fetch/i, friendly: 'Unable to reach the server. Please check your internet connection and try again.' },
    { match: /networkerror/i, friendly: 'A network error occurred. Please check your connection and try again.' },
    { match: /network request failed/i, friendly: 'Unable to connect to the server. Please try again later.' },
    { match: /request timeout/i, friendly: 'The server is taking too long to respond. Please try again.' },
    { match: /aborterror/i, friendly: 'The request was interrupted. Please try again.' },
    { match: /not allowed by cors/i, friendly: 'A configuration error occurred. Please contact support.' },
    { match: /api base url is not configured/i, friendly: 'The connection to the server has not been set up. Please go to Settings to configure it.' },
    { match: /not authenticated/i, friendly: 'Please log in to continue.' },
    { match: /admin access required/i, friendly: 'You need admin access to perform this action.' },
    { match: /not authorized/i, friendly: 'You do not have permission to do that.' },
    { match: /cannot (login|register|create|update|delete)/i, friendly: 'Something went wrong. Please try again.' },
    { match: /validation failed/i, friendly: 'Please check your information and try again.' },
    { match: /invalid email or password/i, friendly: 'The email or password you entered is incorrect.' },
    { match: /user already exists/i, friendly: 'An account with this email already exists.' },
    { match: /user not found/i, friendly: 'We could not find that user.' },
    { match: /service not found/i, friendly: 'We could not find that service. It may have been removed.' },
    { match: /review not found/i, friendly: 'We could not find that review.' },
    { match: /job not found/i, friendly: 'We could not find that job.' },
    { match: /please fill all fields correctly/i, friendly: 'Please fill in all required fields correctly.' },
    { match: /cannot (be|review)/i, friendly: 'Something went wrong. Please try again.' },
    { match: /server error/i, friendly: 'A server error occurred. Our team has been notified.' },
    { match: /internal server error/i, friendly: 'A server error occurred. Our team has been notified.' },
    { match: /too many requests/i, friendly: 'You have made too many requests. Please wait before trying again.' },
    { match: /rate limit/i, friendly: 'You are doing this too often. Please slow down and try again.' },
    { match: /not found$/i, friendly: 'The requested resource was not found.' },
  ];

  const logDevError = (context, error, extra = {}) => {
    if (typeof console !== 'undefined') {
      console.error(`[Student Hustle Hub Error] ${context}:`, error?.message ?? error, extra);
    }
  };

  const getUserFriendlyErrorMessage = (error, fallback = 'Something unexpected happened. Please try again.') => {
    const message = String(error?.message ?? error ?? '').trim();
    if (!message) return fallback;
    for (const { match, friendly } of ERROR_MESSAGE_MAP) {
      if (match.test(message)) return friendly;
    }
    // If the message already looks user-friendly (no stack traces, no HTTP-like codes), return it.
    if (/^[A-Z]/.test(message) && message.length < 200 && !message.includes('\n')) {
      return message;
    }
    return fallback;
  };

  const isNetworkError = (error) => {
    const message = String(error?.message ?? '').toLowerCase();
    return message.includes('failed to fetch')
      || message.includes('networkerror')
      || message.includes('network request failed')
      || message.includes('request timeout')
      || message.includes('aborterror')
      || message.includes('request failed');
  };

  const withLoading = (buttonElement, asyncFn) => {
    return async (...args) => {
      if (!buttonElement) return asyncFn(...args);
      const originalHtml = buttonElement.innerHTML;
      const originalDisabled = buttonElement.disabled;
      try {
        buttonElement.disabled = true;
        buttonElement.innerHTML = '<span class="inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent"></span>';
        return await asyncFn(...args);
      } finally {
        buttonElement.disabled = originalDisabled;
        buttonElement.innerHTML = originalHtml;
      }
    };
  };

  const storageGet = (key) => {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  };

  const storageSet = (key, value) => {
    try {
      localStorage.setItem(key, value);
      return true;
    } catch {
      return false;
    }
  };

  const storageRemove = (key) => {
    try {
      localStorage.removeItem(key);
      return true;
    } catch {
      return false;
    }
  };

  const normalizeUrl = (value) => String(value ?? '').trim().replace(/\/+$/, '');
  const normalizeEmail = (value) => String(value ?? '').trim().toLowerCase();
  const normalizeListingType = (value) => (value === 'buyer' ? 'buyer' : 'seller');
  const isAdminEmail = (email) => ADMIN_EMAILS.includes(normalizeEmail(email));
  const isLocalApiUrl = (value) => /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(String(value ?? '').trim());

  // Security: Escape HTML to prevent XSS attacks
  // Using String.fromCharCode to avoid auto-formatting converting entities
  const escapeHtml = (unsafe) => {
    return String(unsafe ?? '')
      .replace(/&/g, String.fromCharCode(38) + 'amp;')
      .replace(/</g, String.fromCharCode(38) + 'lt;')
      .replace(/>/g, String.fromCharCode(38) + 'gt;')
      .replace(/"/g, String.fromCharCode(38) + 'quot;')
      .replace(/'/g, String.fromCharCode(38) + '#039;');
  };

  const getApiBaseUrl = () => {
    const metaValue = document.querySelector('meta[name="api-base-url"]')?.content;
    const globalValue = globalThis.SHHub_API_BASE_URL;
    const savedValue = storageGet(API_BASE_KEY);
    const isLocal = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';

    // Local development should favor local API values to avoid stale deployed endpoints.
    if (isLocal) {
      const savedLocal = normalizeUrl(savedValue || '');
      if (savedLocal && isLocalApiUrl(savedLocal)) return savedLocal;

      const metaLocal = normalizeUrl(metaValue || '');
      if (metaLocal && isLocalApiUrl(metaLocal)) return metaLocal;

      const fallbackLocal = normalizeUrl('http://localhost:5000/api');
      return fallbackLocal;
    }

    const explicit = normalizeUrl(savedValue || globalValue || metaValue || '');
    if (explicit) return explicit;

    return '';
  };

  const getGoogleClientId = () => {
    const savedValue = storageGet(GOOGLE_CLIENT_KEY);
    const globalValue = globalThis.SHHub_GOOGLE_CLIENT_ID;
    return String(savedValue || globalValue || '').trim();
  };

  const setGoogleClientId = (value) => {
    const normalized = String(value ?? '').trim();
    if (normalized) {
      storageSet(GOOGLE_CLIENT_KEY, normalized);
      return normalized;
    }
    storageRemove(GOOGLE_CLIENT_KEY);
    return '';
  };

  const setApiBaseUrl = (value) => {
    const normalized = normalizeUrl(value);
    if (normalized) {
      storageSet(API_BASE_KEY, normalized);
      return normalized;
    }
    storageRemove(API_BASE_KEY);
    return '';
  };

  const isApiMode = () => Boolean(getApiBaseUrl());

  const DEMO_SERVICES = [];

  const DEMO_REVIEWS = [];

  const safeJsonParse = (value) => {
    if (!value) return null;
    try {
      return JSON.parse(value);
    } catch {
      return null;
    }
  };

  const getStoredUsersIndex = () => {
    const users = safeJsonParse(storageGet(USERS_INDEX_KEY));
    return Array.isArray(users) ? users : [];
  };

  const setStoredUsersIndex = (users) => {
    storageSet(USERS_INDEX_KEY, JSON.stringify(users));
  };

  const findUserByEmailLocal = (email) => {
    if (!email) return null;
    const users = getStoredUsersIndex();
    const normalizedEmail = normalizeEmail(email);
    return users.find((user) => normalizeEmail(user?.email) === normalizedEmail) ?? null;
  };

  const getUserByIdLocal = (userId) => {
    if (!userId) return null;
    const users = getStoredUsersIndex();
    return users.find((user) => user?._id === userId) ?? null;
  };

  const getStoredReviews = () => {
    const reviews = safeJsonParse(storageGet(REVIEWS_KEY));
    return Array.isArray(reviews) ? reviews : [];
  };

  const setStoredReviews = (reviews) => {
    storageSet(REVIEWS_KEY, JSON.stringify(reviews));
  };

  const getHiddenDemoServiceIds = () => {
    const ids = safeJsonParse(storageGet(HIDDEN_DEMO_SERVICES_KEY));
    return Array.isArray(ids) ? ids : [];
  };

  const setHiddenDemoServiceIds = (ids) => {
    storageSet(HIDDEN_DEMO_SERVICES_KEY, JSON.stringify(ids));
  };

  const getHiddenDemoReviewIds = () => {
    const ids = safeJsonParse(storageGet(HIDDEN_DEMO_REVIEWS_KEY));
    return Array.isArray(ids) ? ids : [];
  };

  const setHiddenDemoReviewIds = (ids) => {
    storageSet(HIDDEN_DEMO_REVIEWS_KEY, JSON.stringify(ids));
  };

  const getFavorites = () => {
    const favs = safeJsonParse(storageGet(FAVORITES_KEY));
    return Array.isArray(favs) ? favs : [];
  };

  const isFavorite = (serviceId) => {
    const favs = getFavorites();
    return favs.includes(serviceId);
  };

  const toggleFavorite = (serviceId) => {
    let favs = getFavorites();
    const index = favs.indexOf(serviceId);
    let added = false;
    if (index === -1) {
      favs.push(serviceId);
      added = true;
    } else {
      favs.splice(index, 1);
    }
    storageSet(FAVORITES_KEY, JSON.stringify(favs));
    return added;
  };

  const KENYAN_PHONE_DISPLAY_PREFIX = '+254';
  const KENYAN_MOBILE_BODY_PATTERN = /^(?:1|7)\d{8}$/;

  const getKenyanPhoneBody = (number) => {
    const raw = String(number ?? '').trim();
    if (!raw) return '';

    const compact = raw.replace(/\s+/g, '');
    if (compact.startsWith('+') && !compact.startsWith(KENYAN_PHONE_DISPLAY_PREFIX)) return '';

    let digits = compact.replace(/\D/g, '');
    if (!digits) return '';

    if (digits.startsWith('00')) digits = digits.slice(2);
    if (digits.startsWith('254')) digits = digits.slice(3);
    if (digits.startsWith('0')) digits = digits.slice(1);

    return KENYAN_MOBILE_BODY_PATTERN.test(digits) ? digits : '';
  };

  const normalizeKenyanPhone = (number) => {
    const body = getKenyanPhoneBody(number);
    return body ? `${KENYAN_PHONE_DISPLAY_PREFIX}${body}` : '';
  };

  const toWhatsAppNumber = (number) => {
    const normalized = normalizeKenyanPhone(number);
    return normalized ? normalized.replace(/\D/g, '') : '';
  };

  const KENYAN_PHONE_ERROR = 'Enter a Kenyan WhatsApp number like +254712345678';

  const normalizeOptionalKenyanPhone = (number) => {
    const raw = String(number ?? '').trim();
    const normalized = normalizeKenyanPhone(raw);
    if (raw && !normalized) throw new Error(KENYAN_PHONE_ERROR);
    return normalized;
  };

  const requireKenyanPhone = (number) => {
    const normalized = normalizeOptionalKenyanPhone(number);
    if (!normalized) throw new Error(KENYAN_PHONE_ERROR);
    return normalized;
  };

  const normalizeUserPayload = (user, existing = {}) => {
    const email = normalizeEmail(user?.email ?? existing?.email ?? '');
    return {
      ...existing,
      ...(user ?? {}),
      _id: String(user?._id ?? existing?._id ?? `local-user-${Date.now()}`),
      name: String(user?.name ?? existing?.name ?? 'Student User').trim(),
      email,
      googleId: String(user?.googleId ?? existing?.googleId ?? '').trim(),
      university: String(user?.university ?? existing?.university ?? 'Campus University').trim(),
      course: String(user?.course ?? existing?.course ?? 'N/A').trim(),
      image: String(user?.image ?? existing?.image ?? '').trim(),
      whatsappNumber: normalizeKenyanPhone(user?.whatsappNumber ?? existing?.whatsappNumber ?? ''),
      bio: String(user?.bio ?? existing?.bio ?? '').trim(),
      marketMode: normalizeListingType(user?.marketMode ?? existing?.marketMode),
      isAdmin: Boolean(user?.isAdmin ?? existing?.isAdmin ?? isAdminEmail(email)),
      isSuspended: Boolean(user?.isSuspended ?? existing?.isSuspended ?? false),
      suspensionReason: String(user?.suspensionReason ?? existing?.suspensionReason ?? '').trim(),
      googleConnected: Boolean(user?.googleId ?? existing?.googleId ?? false),
      token: String(user?.token ?? existing?.token ?? '').trim(),
    };
  };

  const getUser = () => {
    const parsed = safeJsonParse(storageGet(USER_KEY));
    if (!parsed) return null;
    return normalizeUserPayload(parsed);
  };

  const upsertUsersIndex = (user) => {
    const users = getStoredUsersIndex();
    const email = normalizeEmail(user?.email);
    const idxByEmail = email ? users.findIndex((item) => normalizeEmail(item?.email) === email) : -1;
    const idxById = idxByEmail >= 0 ? idxByEmail : users.findIndex((item) => item?._id === user?._id);
    const existing = idxById >= 0 ? users[idxById] : null;
    const isFirstUser = users.length === 0 && idxById < 0;
    const normalizedUser = normalizeUserPayload(user, existing ?? {});

    const now = new Date().toISOString();
    const nextUser = {
      ...normalizedUser,
      isAdmin: Boolean(normalizedUser.isAdmin || isFirstUser),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      lastSeenAt: now,
    };

    if (idxById >= 0) users[idxById] = nextUser;
    else users.unshift(nextUser);

    setStoredUsersIndex(users);
    return nextUser;
  };

  const setUser = (user) => {
    const mergedUser = upsertUsersIndex(user ?? {});
    storageSet(USER_KEY, JSON.stringify(mergedUser));
    return mergedUser;
  };

  const clearUser = () => {
    storageRemove(USER_KEY);
  };

  const getStoredServices = () => {
    const services = safeJsonParse(storageGet(SERVICES_KEY));
    return Array.isArray(services) ? services : [];
  };

  const setStoredServices = (services) => {
    storageSet(SERVICES_KEY, JSON.stringify(services));
  };

  const parseApiResponse = async (response) => {
    const raw = await response.text();
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  };

  const getApiErrorMessage = (payload, fallback) => {
    if (payload?.message) return payload.message;
    if (Array.isArray(payload?.errors) && payload.errors[0]?.msg) return payload.errors[0].msg;
    return fallback;
  };

  const getPublicApiCacheKey = (baseUrl, path) => `${PUBLIC_API_CACHE_PREFIX}${baseUrl}${path}`;

  const readPublicApiCache = (cacheKey, ttlMs = PUBLIC_API_CACHE_TTL_MS) => {
    const entry = safeJsonParse(storageGet(cacheKey));
    if (!entry || typeof entry !== 'object' || !('payload' in entry)) return null;
    const cachedAt = Number(entry.cachedAt ?? 0);
    if (!Number.isFinite(cachedAt) || cachedAt <= 0) return null;
    if (Number.isFinite(ttlMs) && Date.now() - cachedAt > ttlMs) return null;
    return entry.payload;
  };

  const writePublicApiCache = (cacheKey, payload) => {
    storageSet(cacheKey, JSON.stringify({ cachedAt: Date.now(), payload }));
  };

  const clearPublicApiCache = () => {
    storageRemove('shhub_browse_cache');
    try {
      for (let index = localStorage.length - 1; index >= 0; index -= 1) {
        const key = localStorage.key(index);
        if (key?.startsWith(PUBLIC_API_CACHE_PREFIX)) localStorage.removeItem(key);
      }
    } catch {
      // Ignore storage cleanup failures; fresh network data will still be requested.
    }
  };

  const apiRequest = async (path, options = {}) => {
    const baseUrl = getApiBaseUrl();
    if (!baseUrl) throw new Error('API base URL is not configured');

    const method = String(options.method ?? 'GET').toUpperCase();
    const body = options.body;
    const requireAuthHeader = options.auth !== false;
    const cacheTtlMs = Number(options.cacheTtlMs ?? 0);
    const canUsePublicCache = method === 'GET' && !requireAuthHeader && cacheTtlMs > 0;
    const cacheKey = canUsePublicCache ? getPublicApiCacheKey(baseUrl, path) : '';

    if (canUsePublicCache) {
      const cachedPayload = readPublicApiCache(cacheKey, cacheTtlMs);
      if (cachedPayload !== null) return cachedPayload;
      const pendingRequest = apiPendingRequests.get(cacheKey);
      if (pendingRequest) return pendingRequest;
    }

    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';

    if (requireAuthHeader) {
      const token = getUser()?.token;
      if (token) headers.Authorization = `Bearer ${token}`;
    }

    const requestPromise = (async () => {
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timeoutId = controller ? setTimeout(() => controller.abort(), API_REQUEST_TIMEOUT_MS) : null;

      try {
        const response = await fetch(`${baseUrl}${path}`, {
          method,
          headers,
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: controller?.signal,
        });

        const payload = await parseApiResponse(response);
        if (!response.ok) {
          const fallback = `Request failed (${response.status})`;
          throw new Error(getApiErrorMessage(payload, fallback));
        }

        if (canUsePublicCache) writePublicApiCache(cacheKey, payload);
        return payload;
      } catch (error) {
        if (canUsePublicCache) {
          const stalePayload = readPublicApiCache(cacheKey, Number.POSITIVE_INFINITY);
          if (stalePayload !== null) return stalePayload;
        }
        if (error?.name === 'AbortError') {
          throw new Error(`Request timeout after ${Math.round(API_REQUEST_TIMEOUT_MS / 1000)} seconds`);
        }
        throw error;
      } finally {
        if (timeoutId) clearTimeout(timeoutId);
        if (canUsePublicCache) apiPendingRequests.delete(cacheKey);
      }
    })();

    if (canUsePublicCache) apiPendingRequests.set(cacheKey, requestPromise);
    return requestPromise;
  };

  const formatKES = (value) => {
    const amount = Number(value ?? 0);
    const safeAmount = Number.isFinite(amount) ? amount : 0;
    return `KES ${safeAmount.toLocaleString('en-KE')}`;
  };

  const getAllServices = () => {
    const hiddenDemoIds = new Set(getHiddenDemoServiceIds());
    const visibleDemoServices = DEMO_SERVICES.filter((service) => !hiddenDemoIds.has(service._id));
    const merged = [...getStoredServices(), ...visibleDemoServices];
    return merged.sort((a, b) => {
      const aTime = new Date(a.createdAt ?? 0).getTime();
      const bTime = new Date(b.createdAt ?? 0).getTime();
      return bTime - aTime;
    });
  };

  const getServiceById = (id) => {
    if (!id) return null;
    const hiddenDemoIds = new Set(getHiddenDemoServiceIds());
    const demo = hiddenDemoIds.has(id) ? null : DEMO_SERVICES.find((s) => s._id === id) ?? null;
    return getStoredServices().find((s) => s._id === id) ?? demo;
  };

  const createService = (data) => {
    const user = getUser();
    if (!user) throw new Error('Not authenticated');

    const now = new Date().toISOString();
    const id = (globalThis.crypto?.randomUUID?.() ?? `local-${Date.now()}-${Math.random().toString(16).slice(2)}`);

    const listingType = normalizeListingType(data?.listingType ?? user.marketMode);
    const contactValue = requireKenyanPhone(data?.contactInfo ?? user.whatsappNumber ?? '');

    const service = {
      _id: id,
      title: String(data?.title ?? '').trim(),
      description: String(data?.description ?? '').trim(),
      category: String(data?.category ?? '').trim(),
      listingType,
      price: Number(data?.price ?? 0),
      contactInfo: contactValue,
      createdAt: now,
      user: {
        _id: user._id ?? 'local-user',
        name: user.name ?? 'Student User',
        university: user.university ?? 'Campus University',
        email: user.email ?? '',
        whatsappNumber: user.whatsappNumber ?? '',
        image: user.image ?? `https://i.pravatar.cc/100?u=${encodeURIComponent(user.email ?? user.name ?? 'user')}`,
      },
    };

    if (!service.title || !service.description || !service.category || !service.contactInfo || !Number.isFinite(service.price) || service.price <= 0) {
      throw new Error('Please fill all fields correctly');
    }

    const services = getStoredServices();
    services.unshift(service);
    setStoredServices(services);
    return service;
  };

  const addServiceToLocalCache = (service) => {
    if (!service?._id) return;
    const services = getStoredServices();
    const index = services.findIndex((s) => s._id === service._id);
    if (index > -1) {
      // Update if it already exists
      services[index] = service;
    } else {
      // Add if it's new
      services.unshift(service);
    }
    setStoredServices(services);
  };

  const getMyServices = () => {
    const user = getUser();
    if (!user) return [];
    return getStoredServices().filter((s) => s.user?._id === user._id);
  };

  const deleteService = (id) => {
    const user = getUser();
    if (!user) throw new Error('Not authenticated');

    const services = getStoredServices();
    const index = services.findIndex((s) => s._id === id);
    if (index === -1) return false;
    if (services[index]?.user?._id !== user._id) throw new Error('Not authorized');

    services.splice(index, 1);
    setStoredServices(services);
    return true;
  };

  const updateService = (id, updates) => {
    const user = getUser();
    if (!user) throw new Error('Not authenticated');

    const services = getStoredServices();
    const index = services.findIndex((s) => s._id === id);
    if (index === -1) throw new Error('Service not found');

    const existingService = services[index];
    if (existingService?.user?._id !== user._id) throw new Error('Not authorized');

    const title = String(updates?.title ?? existingService.title ?? '').trim();
    const description = String(updates?.description ?? existingService.description ?? '').trim();
    const category = String(updates?.category ?? existingService.category ?? '').trim();
    const listingType = normalizeListingType(updates?.listingType ?? existingService.listingType);
    const contactInfo = requireKenyanPhone(updates?.contactInfo ?? existingService.contactInfo ?? '');
    const price = Number(updates?.price ?? existingService.price ?? 0);

    if (!title || !description || !category || !contactInfo || !Number.isFinite(price) || price <= 0) {
      throw new Error('Please fill all fields correctly');
    }

    const nextService = {
      ...existingService,
      title,
      description,
      category,
      listingType,
      contactInfo,
      price,
      updatedAt: new Date().toISOString(),
    };

    services[index] = nextService;
    setStoredServices(services);
    return nextService;
  };

  const updateProfile = (updates) => {
    const currentUser = getUser();
    if (!currentUser) throw new Error('Not authenticated');
    const whatsappNumber = normalizeOptionalKenyanPhone(updates?.whatsappNumber ?? currentUser.whatsappNumber ?? '');

    const nextUser = {
      ...currentUser,
      name: String(updates?.name ?? currentUser.name ?? '').trim(),
      email: String(updates?.email ?? currentUser.email ?? '').trim(),
      university: String(updates?.university ?? currentUser.university ?? '').trim(),
      course: String(updates?.course ?? currentUser.course ?? '').trim(),
      whatsappNumber,
      bio: String(updates?.bio ?? currentUser.bio ?? '').trim(),
      image: String(updates?.image ?? currentUser.image ?? '').trim(),
      marketMode: normalizeListingType(updates?.marketMode ?? currentUser.marketMode),
    };

    if (!nextUser.name) throw new Error('Name is required');
    if (!nextUser.email) throw new Error('Email is required');
    if (!nextUser.university) throw new Error('University is required');

    setUser(nextUser);

    const services = getStoredServices();
    const syncedServices = services.map((service) => {
      if (service?.user?._id !== currentUser._id) return service;
      return {
        ...service,
        user: {
          ...service.user,
          name: nextUser.name,
          email: nextUser.email,
          university: nextUser.university,
          whatsappNumber: nextUser.whatsappNumber,
          image: nextUser.image || service.user?.image,
        },
      };
    });

    setStoredServices(syncedServices);
    return nextUser;
  };

  const getAllReviews = () => {
    const hiddenDemoReviewIds = new Set(getHiddenDemoReviewIds());
    const visibleDemoReviews = DEMO_REVIEWS.filter((review) => !hiddenDemoReviewIds.has(review._id));
    const merged = [...getStoredReviews(), ...visibleDemoReviews];
    return merged.sort((a, b) => {
      const aTime = new Date(a.createdAt ?? 0).getTime();
      const bTime = new Date(b.createdAt ?? 0).getTime();
      return bTime - aTime;
    });
  };

  const getReviewsForUser = (studentId) => {
    const targetId = String(studentId ?? '').trim();
    if (!targetId) return [];
    return getAllReviews().filter((review) => String(review?.studentId ?? '') === targetId);
  };

  const getRatingSummaryForUser = (studentId) => {
    const reviews = getReviewsForUser(studentId);
    const count = reviews.length;
    if (count === 0) return { average: 0, count: 0 };
    const total = reviews.reduce((sum, review) => sum + Number(review?.rating ?? 0), 0);
    const average = total / count;
    return {
      average: Number.isFinite(average) ? average : 0,
      count,
    };
  };

  const addReview = (payload) => {
    const reviewer = getUser();
    if (!reviewer) throw new Error('Please login to leave a review');

    const studentId = String(payload?.studentId ?? '').trim();
    if (!studentId) throw new Error('Student ID is required');
    if (reviewer._id === studentId) throw new Error('You cannot review your own profile');

    const rating = Number(payload?.rating ?? 0);
    if (!Number.isFinite(rating) || rating < 1 || rating > 5) {
      throw new Error('Rating must be between 1 and 5');
    }

    const comment = String(payload?.comment ?? '').trim();
    if (comment.length < 6) throw new Error('Please write a slightly longer review');

    const serviceId = String(payload?.serviceId ?? '').trim();
    const now = new Date().toISOString();
    const storedReviews = getStoredReviews();

    const existingIndex = storedReviews.findIndex((review) =>
      review?.serviceId === serviceId
      && review?.studentId === studentId
      && review?.reviewerUserId === reviewer._id);

    if (existingIndex >= 0) {
      const updated = {
        ...storedReviews[existingIndex],
        rating,
        comment,
        updatedAt: now,
      };
      storedReviews[existingIndex] = updated;
      setStoredReviews(storedReviews);
      return updated;
    }

    const newReview = {
      _id: globalThis.crypto?.randomUUID?.() ?? `local-review-${Date.now()}-${Math.random().toString(16).slice(2)}`,
      studentId,
      serviceId,
      reviewerUserId: reviewer._id,
      reviewerName: reviewer.name ?? 'Anonymous student',
      reviewerEmail: reviewer.email ?? '',
      rating,
      comment,
      createdAt: now,
    };
    storedReviews.unshift(newReview);
    setStoredReviews(storedReviews);
    return newReview;
  };

  const deleteReview = (reviewId) => {
    const user = getUser();
    if (!user) throw new Error('Not authenticated');
    if (!user.isAdmin) throw new Error('Admin access required');

    const targetId = String(reviewId ?? '').trim();
    if (!targetId) throw new Error('Review ID is required');

    const storedReviews = getStoredReviews();
    const index = storedReviews.findIndex((review) => review?._id === targetId);
    if (index >= 0) {
      storedReviews.splice(index, 1);
      setStoredReviews(storedReviews);
      return true;
    }

    const isDemoReview = DEMO_REVIEWS.some((review) => review._id === targetId);
    if (!isDemoReview) return false;

    const hiddenIds = getHiddenDemoReviewIds();
    if (!hiddenIds.includes(targetId)) {
      hiddenIds.push(targetId);
      setHiddenDemoReviewIds(hiddenIds);
    }
    return true;
  };

  const getAdminUsersLocal = () => {
    const users = getStoredUsersIndex();
    return users.sort((a, b) => new Date(b.lastSeenAt ?? 0).getTime() - new Date(a.lastSeenAt ?? 0).getTime());
  };

  const getAdminServicesLocal = () => getAllServices();
  const getAdminReviewsLocal = () => getAllReviews();

  const getAdminStatsLocal = () => {
    const users = getAdminUsersLocal();
    const services = getAdminServicesLocal();
    const reviews = getAdminReviewsLocal();
    const now = Date.now();
    const activeUsers = users.filter((user) => (now - new Date(user.lastSeenAt ?? 0).getTime()) <= (1000 * 60 * 60 * 24 * 7)).length;
    const averageRating = reviews.length
      ? reviews.reduce((sum, review) => sum + Number(review?.rating ?? 0), 0) / reviews.length
      : 0;

    return {
      usersCount: users.length,
      activeUsers,
      servicesCount: services.length,
      reviewsCount: reviews.length,
      buyersCount: services.filter((service) => service?.listingType === 'buyer').length,
      sellersCount: services.filter((service) => service?.listingType !== 'buyer').length,
      averageRating: Number.isFinite(averageRating) ? averageRating : 0,
    };
  };

  const setUserAdminLocal = (userId, enabled) => {
    const users = getStoredUsersIndex();
    const index = users.findIndex((item) => item?._id === userId);
    if (index === -1) throw new Error('User not found');

    users[index] = {
      ...users[index],
      isAdmin: Boolean(enabled),
      updatedAt: new Date().toISOString(),
    };
    setStoredUsersIndex(users);

    const current = getUser();
    if (current?._id === userId) {
      setUser({
        ...current,
        isAdmin: Boolean(enabled),
      });
    }
    return users[index];
  };

  const setUserSuspendedLocal = (userId, enabled, reason = '') => {
    const cleanReason = String(reason ?? '').trim();
    const users = getStoredUsersIndex();
    const index = users.findIndex((item) => item?._id === userId);
    if (index === -1) throw new Error('User not found');

    users[index] = {
      ...users[index],
      isSuspended: Boolean(enabled),
      suspensionReason: Boolean(enabled) ? cleanReason : '',
      updatedAt: new Date().toISOString(),
    };
    setStoredUsersIndex(users);

    const current = getUser();
    if (current?._id === userId) {
      setUser({
        ...current,
        isSuspended: Boolean(enabled),
        suspensionReason: Boolean(enabled) ? cleanReason : '',
      });
    }
    return users[index];
  };

  const adminDeleteUserLocal = (userId) => {
    const currentUser = getUser();
    if (!currentUser?.isAdmin) throw new Error('Admin access required');

    const targetId = String(userId ?? '').trim();
    if (!targetId) throw new Error('User ID is required');
    if (currentUser?._id === targetId) throw new Error('You cannot delete your own account');

    const users = getStoredUsersIndex();
    const index = users.findIndex((item) => item?._id === targetId);
    if (index === -1) throw new Error('User not found');

    users.splice(index, 1);
    setStoredUsersIndex(users);

    const storedServices = getStoredServices();
    const removedServiceIds = storedServices
      .filter((service) => service?.user?._id === targetId)
      .map((service) => service._id);
    const remainingServices = storedServices.filter((service) => service?.user?._id !== targetId);
    setStoredServices(remainingServices);

    const storedReviews = getStoredReviews();
    const filteredReviews = storedReviews.filter((review) => {
      const byUser = String(review?.reviewerUserId ?? '') === targetId;
      const aboutUser = String(review?.studentId ?? '') === targetId;
      const forService = removedServiceIds.includes(review?.serviceId);
      return !(byUser || aboutUser || forService);
    });
    setStoredReviews(filteredReviews);

    return true;
  };

  const adminDeleteServiceLocal = (serviceId) => {
    const user = getUser();
    if (!user?.isAdmin) throw new Error('Admin access required');

    const targetId = String(serviceId ?? '').trim();
    if (!targetId) throw new Error('Service ID is required');

    const storedServices = getStoredServices();
    const storedIndex = storedServices.findIndex((service) => service?._id === targetId);
    if (storedIndex >= 0) {
      storedServices.splice(storedIndex, 1);
      setStoredServices(storedServices);
    } else {
      const isDemo = DEMO_SERVICES.some((service) => service._id === targetId);
      if (!isDemo) return false;
      const hiddenIds = getHiddenDemoServiceIds();
      if (!hiddenIds.includes(targetId)) {
        hiddenIds.push(targetId);
        setHiddenDemoServiceIds(hiddenIds);
      }
    }

    const storedReviews = getStoredReviews().filter((review) => review?.serviceId !== targetId);
    setStoredReviews(storedReviews);

    const demoReviewsToHide = DEMO_REVIEWS.filter((review) => review?.serviceId === targetId).map((review) => review._id);
    if (demoReviewsToHide.length) {
      const hiddenReviewIds = getHiddenDemoReviewIds();
      const mergedHiddenIds = Array.from(new Set([...hiddenReviewIds, ...demoReviewsToHide]));
      setHiddenDemoReviewIds(mergedHiddenIds);
    }

    return true;
  };

  const adminDeleteReviewLocal = (reviewId) => {
    const user = getUser();
    if (!user?.isAdmin) throw new Error('Admin access required');
    return deleteReview(reviewId);
  };

  const resetLocalDemoData = () => {
    const currentUser = getUser();
    storageRemove(SERVICES_KEY);
    storageRemove(REVIEWS_KEY);
    storageRemove(USERS_INDEX_KEY);
    storageRemove(HIDDEN_DEMO_SERVICES_KEY);
    storageRemove(HIDDEN_DEMO_REVIEWS_KEY);

    if (currentUser) setUser(currentUser);
    return true;
  };

  const mergeAndSetUser = (payload) => {
    const existing = getUser() ?? {};
    const nextUser = {
      ...existing,
      ...(payload ?? {}),
    };
    if (payload?.token) nextUser.token = payload.token;
    else if (existing.token) nextUser.token = existing.token;
    setUser(nextUser);
    return nextUser;
  };

  const apiLogin = async (email, password) => {
    const data = await apiRequest('/auth/login', {
      method: 'POST',
      auth: false,
      body: { email, password },
    });
    return mergeAndSetUser(data);
  };

  const apiRegister = async (userData) => {
    const data = await apiRequest('/auth/register', {
      method: 'POST',
      auth: false,
      body: userData,
    });
    return mergeAndSetUser(data);
  };

  const apiGoogleAuth = async (payload) => {
    const data = await apiRequest('/auth/google', {
      method: 'POST',
      auth: false,
      body: payload,
    });
    return mergeAndSetUser(data);
  };

  const apiCheckEmailExists = async (email) => {
    if (!email) return false;
    const data = await apiRequest(`/auth/exists?email=${encodeURIComponent(String(email).trim())}`, { auth: false });
    return Boolean(data?.exists);
  };

  const apiGetProfile = async () => {
    const data = await apiRequest('/auth/me');
    return mergeAndSetUser(data);
  };

  const apiUpdateProfile = async (updates) => {
    const body = { ...(updates ?? {}) };
    if (Object.prototype.hasOwnProperty.call(body, 'whatsappNumber')) {
      body.whatsappNumber = normalizeOptionalKenyanPhone(body.whatsappNumber);
    }
    // Use PATCH so only the provided fields are validated and updated.
    // This prevents unrelated fields (e.g., an existing Base64 image) from
    // being re-validated and causing spurious "Image URL is too long" errors.
    const data = await apiRequest('/auth/me', {
      method: 'PATCH',
      body,
    });
    clearPublicApiCache();
    return mergeAndSetUser(data);
  };

  const apiUpdatePassword = async (payload) => {
    return apiRequest('/auth/password', {
      method: 'PUT',
      body: payload,
    });
  };

  const apiGetUserById = async (id) => {
    if (!id) throw new Error('User ID is required');
    return apiRequest(`/users/${encodeURIComponent(id)}`, { auth: false, cacheTtlMs: PUBLIC_API_CACHE_TTL_MS });
  };

  const buildQueryString = (params) => {
    const query = new URLSearchParams();
    Object.entries(params ?? {}).forEach(([key, value]) => {
      const text = String(value ?? '').trim();
      if (text) query.set(key, text);
    });
    const serialized = query.toString();
    return serialized ? `?${serialized}` : '';
  };

  const apiGetServices = async (filters = {}) => {
    const query = buildQueryString(filters);
    return apiRequest(`/services${query}`, { auth: false, cacheTtlMs: PUBLIC_API_CACHE_TTL_MS });
  };

  const apiGetServiceById = async (id) => {
    if (!id) throw new Error('Service ID is required');
    return apiRequest(`/services/${encodeURIComponent(id)}`, { auth: false, cacheTtlMs: PUBLIC_API_CACHE_TTL_MS });
  };

  const apiGetMyServices = async () => apiRequest('/services/my-services');

  const apiCreateService = async (data) => {
    const body = {
      ...(data ?? {}),
      contactInfo: requireKenyanPhone(data?.contactInfo),
    };
    const createdService = await apiRequest('/services', {
      method: 'POST',
      body,
    });
    clearPublicApiCache();
    return createdService;
  };

  const apiUpdateService = async (id, updates) => {
    if (!id) throw new Error('Service ID is required');
    const body = { ...(updates ?? {}) };
    if (Object.prototype.hasOwnProperty.call(body, 'contactInfo')) {
      body.contactInfo = requireKenyanPhone(body.contactInfo);
    }
    const updatedService = await apiRequest(`/services/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body,
    });
    clearPublicApiCache();
    return updatedService;
  };

  const apiDeleteService = async (id) => {
    if (!id) throw new Error('Service ID is required');
    await apiRequest(`/services/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    clearPublicApiCache();
    return true;
  };

  const apiGetReviewsForUser = async (studentId) => {
    if (!studentId) throw new Error('Student ID is required');
    return apiRequest(`/reviews/user/${encodeURIComponent(studentId)}`, { auth: false, cacheTtlMs: PUBLIC_API_CACHE_TTL_MS });
  };

  const apiCreateReview = async (payload) => {
    const review = await apiRequest('/reviews', {
      method: 'POST',
      body: payload,
    });
    clearPublicApiCache();
    return review;
  };

  const apiDeleteReview = async (reviewId) => {
    const currentUser = getUser();
    if (!currentUser?.isAdmin) throw new Error('Admin access required');
    if (!reviewId) throw new Error('Review ID is required');
    await apiRequest(`/reviews/${encodeURIComponent(reviewId)}`, {
      method: 'DELETE',
    });
    clearPublicApiCache();
    return true;
  };

  const apiCreateReport = async (payload) => {
    return apiRequest('/reports', {
      method: 'POST',
      body: payload,
    });
  };

  const apiCreateJob = async (payload) => {
    return apiRequest('/jobs', {
      method: 'POST',
      body: payload,
    });
  };

  const apiGetMyJobs = async (filters = {}) => {
    const query = buildQueryString(filters);
    return apiRequest(`/jobs/my${query}`);
  };

  const apiGetMyJobSummary = async (role) => {
    const query = buildQueryString({ role });
    return apiRequest(`/jobs/my/summary${query}`);
  };

  const apiUpdateJobStatus = async (jobId, status) => {
    if (!jobId) throw new Error('Job ID is required');
    return apiRequest(`/jobs/${encodeURIComponent(jobId)}/status`, {
      method: 'PUT',
      body: { status },
    });
  };

  const apiGetAdminStats = async () => apiRequest('/admin/stats');
  const apiGetAdminUsers = async () => apiRequest('/admin/users');
  const apiGetAdminServices = async () => apiRequest('/admin/services');
  const apiGetAdminReviews = async () => apiRequest('/admin/reviews');

  const apiSetUserAdmin = async (userId, enabled) => {
    if (!userId) throw new Error('User ID is required');
    const user = await apiRequest(`/admin/users/${encodeURIComponent(userId)}/role`, {
      method: 'PUT',
      body: { isAdmin: Boolean(enabled) },
    });
    clearPublicApiCache();
    return user;
  };

  const apiSetUserSuspended = async (userId, enabled, reason = '') => {
    if (!userId) throw new Error('User ID is required');
    const user = await apiRequest(`/admin/users/${encodeURIComponent(userId)}/suspend`, {
      method: 'PUT',
      body: { isSuspended: Boolean(enabled), reason: String(reason ?? '').trim() },
    });
    clearPublicApiCache();
    return user;
  };

  const apiAdminDeleteService = async (serviceId) => {
    if (!serviceId) throw new Error('Service ID is required');
    await apiRequest(`/admin/services/${encodeURIComponent(serviceId)}`, {
      method: 'DELETE',
    });
    clearPublicApiCache();
    return true;
  };

  const apiAdminDeleteUser = async (userId) => {
    if (!userId) throw new Error('User ID is required');
    await apiRequest(`/admin/users/${encodeURIComponent(userId)}`, {
      method: 'DELETE',
    });
    clearPublicApiCache();
    return true;
  };

  const apiAdminDeleteReview = async (reviewId) => {
    if (!reviewId) throw new Error('Review ID is required');
    await apiRequest(`/admin/reviews/${encodeURIComponent(reviewId)}`, {
      method: 'DELETE',
    });
    clearPublicApiCache();
    return true;
  };

  const refreshIcons = () => {
    if (window.lucide?.createIcons) {
      window.lucide.createIcons();
    } else {
      // Retry if Lucide isn't loaded yet (can happen on initial load with slow CDN)
      setTimeout(() => {
        if (window.lucide?.createIcons) {
          window.lucide.createIcons();
        }
      }, 100);
    }
  };

  const getThemePreference = () => {
    const saved = storageGet(THEME_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
    if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) return 'dark';
    return 'light';
  };

  const applyTheme = (theme) => {
    const isDark = theme === 'dark';
    document.documentElement.classList.toggle('dark', isDark);
    storageSet(THEME_KEY, isDark ? 'dark' : 'light');

    document.querySelectorAll('[data-theme-icon]').forEach((iconHost) => {
      iconHost.setAttribute('data-lucide', isDark ? 'sun' : 'moon');
    });
    refreshIcons();
  };

  const toggleTheme = () => {
    applyTheme(document.documentElement.classList.contains('dark') ? 'light' : 'dark');
  };

  const showToast = (message, type = 'neutral') => {
    let container = document.getElementById('shhub-toast-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'shhub-toast-container';
      container.className = 'toast-container';
      document.body.appendChild(container);
    }

    const toast = document.createElement('div');
    const colors = {
      success: 'bg-emerald-500 text-white shadow-emerald-500/20',
      error: 'bg-rose-600 text-white shadow-rose-600/20',
      neutral: 'bg-slate-800 text-white dark:bg-white dark:text-slate-900 shadow-slate-900/10',
    };
    const icon = type === 'success' ? 'check-circle' : type === 'error' ? 'alert-circle' : 'info';

    toast.className = `toast flex items-center gap-3 rounded-xl px-4 py-3 text-sm font-medium shadow-lg ${colors[type] || colors.neutral}`;
    toast.innerHTML = `
      <i data-lucide="${icon}" class="h-5 w-5 shrink-0"></i>
      <span>${message}</span>
    `;

    container.appendChild(toast);
    if (window.lucide?.createIcons) window.lucide.createIcons();

    // Remove after 4 seconds
    setTimeout(() => {
      toast.style.transition = 'all 0.3s ease';
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(10px)';
      setTimeout(() => toast.remove(), 300);
    }, 4000);
  };

  // Store a toast message so it can be shown after a page navigation/redirect.
  const showToastAfterRedirect = (message, type = 'neutral') => {
    try {
      sessionStorage.setItem(PENDING_TOAST_KEY, JSON.stringify({ message: String(message ?? ''), type }));
    } catch {
      // If sessionStorage is unavailable, fall back to showing the toast immediately.
      showToast(message, type);
    }
  };

  // Display any pending toast that was stored before a page navigation.
  const showPendingToast = () => {
    let pending = null;
    try {
      const raw = sessionStorage.getItem(PENDING_TOAST_KEY);
      if (raw) {
        pending = safeJsonParse(raw);
        sessionStorage.removeItem(PENDING_TOAST_KEY);
      }
    } catch {
      // Ignore storage errors; no pending toast will be shown.
    }
    if (pending?.message) {
      showToast(pending.message, pending.type === 'success' || pending.type === 'error' ? pending.type : 'neutral');
    }
  };

  const requireAuth = () => {
    if (!getUser()) window.location.replace('login.html');
  };

  const logout = (redirectTo = 'login.html') => {
    clearUser();
    window.location.href = redirectTo;
  };

  const SUPPORT_NUMBER_DISPLAY = '+254710236087';
  const SUPPORT_NUMBER_INTL = toWhatsAppNumber(SUPPORT_NUMBER_DISPLAY);
  const SUPPORT_MESSAGE = encodeURIComponent('Hi, I need help with Student Hustle Hub.');
  const SUPPORT_LINK = `https://wa.me/${SUPPORT_NUMBER_INTL}?text=${SUPPORT_MESSAGE}`;

  const getCurrentPage = () => {
    const page = window.location.pathname.split('/').pop();
    return (page && page.length ? page : 'index.html').toLowerCase();
  };

  const linkClass = (isMobile = false, isActive = false) =>
    [
      'inline-flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium transition-all',
      isActive
        ? 'bg-primary/10 text-primary ring-1 ring-primary/20 dark:bg-teal-500/15 dark:text-teal-300 dark:ring-teal-500/30'
        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/80 dark:text-slate-300 dark:hover:text-white dark:hover:bg-slate-800/70',
      isMobile ? 'w-full justify-start' : '',
    ].filter(Boolean).join(' ');

  const buttonClass = (variant = 'ghost', isMobile = false) => {
    const base = [
      'inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-semibold',
      'transition-all',
      isMobile ? 'w-full justify-start' : '',
    ];

    const variants = {
      ghost: [
        'text-slate-600 hover:text-slate-900 hover:bg-slate-100/80',
        'dark:text-slate-300 dark:hover:text-white dark:hover:bg-slate-800/70',
      ],
      primary: [
        'bg-primary text-white shadow-sm shadow-primary/20 hover:brightness-110',
      ],
      support: [
        'border border-emerald-500/25 bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/15',
        'dark:border-emerald-400/25 dark:bg-emerald-500/15 dark:text-emerald-300 dark:hover:bg-emerald-500/25',
      ],
      danger: [
        'text-rose-600 hover:text-rose-700 hover:bg-rose-500/10',
        'dark:text-rose-400 dark:hover:text-rose-300 dark:hover:bg-rose-500/15',
      ],
    };

    return base.concat(variants[variant] ?? variants.ghost).join(' ');
  };

  const navLink = (href, icon, label, isMobile = false) => {
    const isActive = getCurrentPage() === href.toLowerCase();
    return `<a href="${href}" class="${linkClass(isMobile, isActive)}"${isActive ? ' aria-current="page"' : ''}><i data-lucide="${icon}" class="h-4 w-4"></i>${label}</a>`;
  };


  const supportLink = (isMobile = false) =>
    `<button type="button" data-action="help" class="${buttonClass('support', isMobile)}"><i data-lucide="message-circle" class="h-4 w-4"></i>Help</button>`;

  const buildLinks = (user, isMobile = false) => {
    const browse = navLink('index.html', 'search', 'Browse', isMobile);
    const adminLink = user?.isAdmin ? navLink('admin.html', 'shield-check', 'Admin', isMobile) : '';

    if (user) {
      return [
        browse,
        navLink('create-service.html', 'plus-circle', 'Post Service', isMobile),
        navLink('dashboard.html', 'layout-dashboard', 'Dashboard', isMobile),
        adminLink,
        supportLink(isMobile),
        `<button type="button" data-action="logout" class="${buttonClass('danger', isMobile)}"><i data-lucide="log-out" class="h-4 w-4"></i>Logout</button>`,
      ].filter(Boolean).join('');
    }

    return [
      browse,
      navLink('login.html', 'log-in', 'Login', isMobile),
      supportLink(isMobile),
      `<a href="register.html" class="${buttonClass('primary', isMobile)}">${isMobile ? '<i data-lucide="user-plus" class="h-4 w-4"></i>' : ''}Register</a>`,
    ].join('');
  };

  const renderNavbar = () => {
    const host = document.getElementById('app-navbar');
    if (!host) return;

    // Close any open help dropdown and purge a legacy stuck overlay so it can
    // never block clicks (e.g. on the admin Refresh/Reset buttons).
    removeHelpDropdown();

    const user = getUser();
    const initialTheme = getThemePreference();
    document.documentElement.classList.toggle('dark', initialTheme === 'dark');

    host.innerHTML = `
      <nav class="app-navbar-shell sticky top-0 z-50 border-b border-slate-200/75 bg-white/85 shadow-[0_1px_12px_-4px_rgba(15,23,42,0.08)] backdrop-blur-xl dark:border-slate-800/80 dark:bg-slate-950/85 dark:shadow-[0_4px_20px_-8px_rgba(2,6,23,0.7)]">
        <div class="mx-auto flex max-w-7xl items-center justify-between px-4 py-3.5">
          <a href="index.html" class="inline-flex items-center gap-3 rounded-xl px-2 py-1 text-base font-bold tracking-tight text-slate-900 transition hover:bg-slate-100/80 dark:text-white dark:hover:bg-slate-800/70">
            <span class="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-teal-600 to-emerald-600 text-white shadow-sm shadow-teal-600/25">
              <i data-lucide="briefcase" class="h-5 w-5"></i>
            </span>
            <span class="leading-tight">
              <span class="block">Student Hustle Hub</span>
              <span class="hidden text-xs font-medium text-slate-500 dark:text-slate-400 sm:block">Campus Service Marketplace</span>
            </span>
          </a>

          <div class="hidden items-center gap-1 md:flex">
            ${buildLinks(user, false)}
            <button type="button" data-action="toggle-theme" class="inline-flex items-center gap-2 rounded-xl border border-slate-200/80 bg-white/80 px-3 py-2 text-sm font-medium text-slate-600 transition hover:bg-slate-100 dark:border-slate-700/80 dark:bg-slate-900/80 dark:text-slate-300 dark:hover:bg-slate-800" aria-label="Toggle theme" title="Toggle light/dark theme">
              <i data-theme-icon data-lucide="${initialTheme === 'dark' ? 'sun' : 'moon'}" class="h-4 w-4"></i>
            </button>
          </div>

          <div class="flex items-center gap-1 md:hidden">
            <button type="button" data-action="toggle-theme" class="inline-flex items-center gap-2 rounded-xl border border-slate-200/80 bg-white/80 px-3 py-2 text-sm font-medium text-slate-600 transition hover:bg-slate-100 dark:border-slate-700/80 dark:bg-slate-900/80 dark:text-slate-300 dark:hover:bg-slate-800" aria-label="Toggle theme">
              <i data-theme-icon data-lucide="${initialTheme === 'dark' ? 'sun' : 'moon'}" class="h-4 w-4"></i>
            </button>
            <button type="button" data-action="toggle-menu" class="${buttonClass('ghost', false)}" aria-label="Open menu">
              <i data-lucide="menu" class="h-5 w-5"></i>
            </button>
          </div>
        </div>

        <div id="mobile-menu" class="hidden border-t border-slate-200/75 bg-white/95 px-4 py-3 backdrop-blur-xl dark:border-slate-800/80 dark:bg-slate-950/95 md:hidden">
          <div class="flex flex-col gap-1">
            ${buildLinks(user, true)}
          </div>
        </div>
      </nav>
    `;

    host.querySelectorAll('[data-action="toggle-theme"]').forEach((button) => {
      button.addEventListener('click', toggleTheme);
    });
    host.querySelectorAll('[data-action="logout"]').forEach((button) => {
      button.addEventListener('click', () => logout('login.html'));
    });

    const menuButton = host.querySelector('[data-action="toggle-menu"]');
    const menu = host.querySelector('#mobile-menu');
    menuButton?.addEventListener('click', () => {
      menu?.classList.toggle('hidden');
      refreshIcons();
    });

    // Help button click handler
    host.querySelectorAll('[data-action="help"]').forEach((button) => {
      button.addEventListener('click', (e) => {
        e.preventDefault();
        showHelpDropdown(button);
      });
    });

    // Refresh icons immediately and again after Lucide is confirmed to be loaded
    refreshIcons();
    // Double-check after a brief delay to handle slow CDN loads
    setTimeout(() => {
      refreshIcons();
    }, 50);
  };

  const showHelpDropdown = (anchor, direction = 'down') => {
    // Remove any existing dropdown to avoid stacking.
    removeHelpDropdown();

    const dropdown = document.createElement('div');
    dropdown.id = 'shhub-help-dropdown';
    dropdown.className = 'shhub-help-dropdown absolute z-[10000] w-64 rounded-xl border border-slate-200/70 bg-white p-1.5 shadow-xl dark:border-slate-700/60 dark:bg-slate-900';
    dropdown.style.position = 'fixed';

    const anchorRect = anchor.getBoundingClientRect();

    if (direction === 'up') {
      // Lower navigation (footer) is pinned to the bottom, so the dropdown opens upward.
      dropdown.classList.add('help-dropdown-footer');
      dropdown.style.bottom = (window.innerHeight - anchorRect.top + 4) + 'px';
    } else {
      // Top navigation: open downward (unchanged behavior).
      dropdown.style.top = (anchorRect.bottom + 4) + 'px';
    }

    // On small screens the footer Help button sits on the left, so the
    // dropdown must open to the RIGHT of the button and stay fully inside
    // the viewport (never past the right edge). The positioning itself is
    // handled by the responsive CSS media query (.help-dropdown-footer);
    // here we just expose the button's right edge as a custom property.
    // Desktop/tablet keeps the original right-aligned positioning.
    const isMobile = window.matchMedia('(max-width: 640px)').matches;
    if (direction === 'up' && isMobile) {
      dropdown.style.setProperty('--help-anchor-right', anchorRect.right + 'px');
      dropdown.style.right = 'auto';
    } else {
      // Position near the right edge of the anchor to avoid overflow (unchanged).
      const rightPosition = window.innerWidth - anchorRect.right;
      dropdown.style.right = Math.max(0, rightPosition) + 'px';
    }

    dropdown.innerHTML = `
      <p class="px-3 pb-1 pt-2 text-xs font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">Help</p>
      <button type="button" data-help-action="whatsapp" class="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-emerald-50 dark:text-slate-200 dark:hover:bg-emerald-950/40">
        <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-100 text-emerald-600 dark:bg-emerald-900/50 dark:text-emerald-400">
          <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
        </span>
        <span class="flex flex-col items-start">
          <span class="font-semibold">WhatsApp</span>
          <span class="text-xs font-normal text-slate-500 dark:text-slate-400">Chat with us on WhatsApp</span>
        </span>
      </button>
    `;

    document.body.appendChild(dropdown);

    // WhatsApp action
    dropdown.querySelector('[data-help-action="whatsapp"]').addEventListener('click', () => {
      removeHelpDropdown();
      window.open(SUPPORT_LINK, '_blank', 'noopener,noreferrer');
    });

    // Close when clicking anywhere outside the dropdown (capture phase so the
    // check runs before the target's own handlers, e.g. the Refresh button).
    setTimeout(() => {
      document.addEventListener('click', handleHelpOutsideClick, { capture: true });
    }, 0);

    // Close on Escape.
    document.addEventListener('keydown', handleHelpEscape);

    // Close on window blur (e.g. user switches tabs) to avoid a stuck open menu.
    window.addEventListener('blur', handleHelpBlur);
  };

  const removeHelpDropdown = () => {
    const existing = document.getElementById('shhub-help-dropdown');
    if (existing) existing.remove();
    // Legacy cleanup: purge any full-screen transparent overlay left behind by
    // the old implementation. This invisible overlay blocked all page clicks.
    const legacyOverlay = document.getElementById('help-dropdown-overlay');
    if (legacyOverlay) legacyOverlay.remove();
    document.removeEventListener('click', handleHelpOutsideClick, { capture: true });
    document.removeEventListener('keydown', handleHelpEscape);
    window.removeEventListener('blur', handleHelpBlur);
  };

  const handleHelpOutsideClick = (event) => {
    const dropdown = document.getElementById('shhub-help-dropdown');
    if (!dropdown) return;
    if (dropdown.contains(event.target)) return;
    removeHelpDropdown();
  };

  const handleHelpEscape = (event) => {
    if (event.key !== 'Escape') return;
    removeHelpDropdown();
  };

  const handleHelpBlur = () => {
    removeHelpDropdown();
  };

  // ========== Custom Confirmation Modal ==========
  let confirmModalResolve = null;

  const showConfirmModal = (options) => {
    return new Promise((resolve) => {
      confirmModalResolve = resolve;

      // Remove any existing confirmation modal
      const existing = document.getElementById('shhub-confirm-modal');
      if (existing) existing.remove();

      const { title = 'Confirm', message, confirmText = 'Confirm', cancelText = 'Cancel', variant = 'danger' } = options;

      const variantClasses = {
        danger: 'bg-rose-600 hover:bg-rose-500',
        primary: 'bg-primary hover:bg-primary/90',
        warning: 'bg-amber-600 hover:bg-amber-500',
      };

      const modal = document.createElement('div');
      modal.id = 'shhub-confirm-modal';
      modal.className = 'fixed inset-0 z-[90] flex items-center justify-center p-4 bg-black/30 dark:bg-black/50 backdrop-blur-sm';
      modal.innerHTML = `
        <div class="w-full max-w-md rounded-2xl p-6 shadow-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
          <h3 class="text-lg font-semibold text-slate-900 dark:text-white">${escapeHtml(title)}</h3>
          <p class="mt-2 text-sm text-slate-600 dark:text-slate-300">${escapeHtml(message)}</p>
          <div class="mt-6 flex justify-end gap-3">
            <button type="button" data-confirm-cancel class="rounded-xl border border-slate-200/70 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 dark:border-slate-700/70 dark:bg-slate-950/50 dark:text-slate-200 dark:hover:bg-slate-950/70">${escapeHtml(cancelText)}</button>
            <button type="button" data-confirm-ok class="rounded-xl ${variantClasses[variant] || variantClasses.danger} px-4 py-2 text-sm font-medium text-white transition">${escapeHtml(confirmText)}</button>
          </div>
        </div>
      `;

      document.body.appendChild(modal);
      refreshIcons();

      // Focus the confirm button for accessibility
      const confirmBtn = modal.querySelector('[data-confirm-ok]');
      confirmBtn?.focus();

      const cleanup = () => {
        modal.remove();
        document.removeEventListener('keydown', handleKeydown);
        confirmModalResolve = null;
      };

      const handleKeydown = (e) => {
        if (e.key === 'Escape') {
          cleanup();
          resolve(false);
        }
      };

      document.addEventListener('keydown', handleKeydown);

      modal.querySelector('[data-confirm-cancel]').addEventListener('click', () => {
        cleanup();
        resolve(false);
      });

      modal.querySelector('[data-confirm-ok]').addEventListener('click', () => {
        cleanup();
        resolve(true);
      });

      // Close on backdrop click
      modal.addEventListener('click', (e) => {
        if (e.target === modal) {
          cleanup();
          resolve(false);
        }
      });
    });
  };

  // Convenience wrapper for delete confirmations
  const confirmDelete = (itemName = 'this item') => showConfirmModal({
    title: 'Delete',
    message: `Are you sure you want to delete ${itemName}? This action cannot be undone.`,
    confirmText: 'Delete',
    variant: 'danger',
  });

  // ========== Custom Prompt Modal ==========
  let promptModalResolve = null;

  const showPromptModal = (options) => {
    return new Promise((resolve) => {
      promptModalResolve = resolve;

      // Remove any existing prompt modal
      const existing = document.getElementById('shhub-prompt-modal');
      if (existing) existing.remove();

      const { title = 'Input', message, placeholder = '', defaultValue = '', confirmText = 'OK', cancelText = 'Cancel', inputType = 'text' } = options;

      const modal = document.createElement('div');
      modal.id = 'shhub-prompt-modal';
      modal.className = 'fixed inset-0 z-[90] flex items-center justify-center p-4 bg-black/30 dark:bg-black/50 backdrop-blur-sm';
      modal.innerHTML = `
        <div class="w-full max-w-md rounded-2xl p-6 shadow-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
          <h3 class="text-lg font-semibold text-slate-900 dark:text-white">${escapeHtml(title)}</h3>
          <p class="mt-2 text-sm text-slate-600 dark:text-slate-300">${escapeHtml(message)}</p>
          <input type="${escapeHtml(inputType)}" id="shhub-prompt-input" value="${escapeHtml(defaultValue)}" placeholder="${escapeHtml(placeholder)}" class="mt-4 w-full rounded-xl border border-slate-200/70 bg-white/80 px-3 py-3 text-sm text-slate-900 shadow-sm outline-none ring-primary/30 focus:border-primary/60 focus:ring-4 dark:border-slate-700/60 dark:bg-slate-950/50 dark:text-white" autofocus>
          <div class="mt-6 flex justify-end gap-3">
            <button type="button" data-prompt-cancel class="rounded-xl border border-slate-200/70 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 dark:border-slate-700/70 dark:bg-slate-950/50 dark:text-slate-200 dark:hover:bg-slate-950/70">${escapeHtml(cancelText)}</button>
            <button type="button" data-prompt-ok class="rounded-xl bg-primary px-4 py-2 text-sm font-medium text-white transition hover:brightness-95">${escapeHtml(confirmText)}</button>
          </div>
        </div>
      `;

      document.body.appendChild(modal);
      refreshIcons();

      // Focus the input
      const input = modal.querySelector('#shhub-prompt-input');
      input?.focus();
      input?.select();

      const cleanup = () => {
        modal.remove();
        document.removeEventListener('keydown', handleKeydown);
        promptModalResolve = null;
      };

      const handleKeydown = (e) => {
        if (e.key === 'Escape') {
          cleanup();
          resolve(null);
        }
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          cleanup();
          resolve(input?.value ?? '');
        }
      };

      document.addEventListener('keydown', handleKeydown);

      modal.querySelector('[data-prompt-cancel]').addEventListener('click', () => {
        cleanup();
        resolve(null);
      });

      modal.querySelector('[data-prompt-ok]').addEventListener('click', () => {
        cleanup();
        resolve(input?.value ?? '');
      });

      // Close on backdrop click
      modal.addEventListener('click', (e) => {
        if (e.target === modal) {
          cleanup();
          resolve(null);
        }
      });
    });
  };

  const renderFooter = () => {
    const existingFooter = document.getElementById('app-footer');
    existingFooter?.remove();
    const user = getUser();

    const footer = document.createElement('footer');
    footer.id = 'app-footer';
    footer.className = 'floating-footer-shell fixed inset-x-0 bottom-0 z-40 px-3 pb-3 sm:px-4 sm:pb-4';

    const quickLinks = [
      `<a href="index.html" class="${linkClass(false, getCurrentPage() === 'index.html')}">Browse</a>`,
      `<a href="terms.html" class="${linkClass(false, getCurrentPage() === 'terms.html')}">Terms</a>`,
      `<a href="guidelines.html" class="${linkClass(false, getCurrentPage() === 'guidelines.html')}">Guidelines</a>`,
      user ? `<a href="dashboard.html" class="${linkClass(false, getCurrentPage() === 'dashboard.html')}">Dashboard</a>` : `<a href="login.html" class="${linkClass(false, getCurrentPage() === 'login.html')}">Login</a>`,
      user ? `<a href="create-service.html" class="${linkClass(false, getCurrentPage() === 'create-service.html')}">Post Service</a>` : `<a href="register.html" class="${buttonClass('primary', false)}">Register</a>`,
      user?.isAdmin ? `<a href="admin.html" class="${linkClass(false, getCurrentPage() === 'admin.html')}">Admin</a>` : '',
    ].filter(Boolean).join('');

    footer.innerHTML = `
      <div class="mx-auto max-w-7xl px-4">
        <div class="floating-footer-card rounded-2xl px-4 py-3 sm:px-5">
          <div class="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div class="flex items-center gap-3 min-w-0">
              <span class="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-white ring-1 ring-primary/30 shadow-sm">
                <i data-lucide="briefcase" class="h-4 w-4"></i>
              </span>
              <div class="min-w-0">
                <p class="truncate text-sm font-semibold text-slate-900 dark:text-white">Student Hustle Hub</p>
                <p class="truncate text-xs text-slate-500 dark:text-slate-400">Find trusted student services on campus.</p>
              </div>
            </div>

            <div class="flex flex-wrap items-center gap-2">
              <div class="hidden items-center gap-2 md:flex">
                ${quickLinks}
              </div>
              <button type="button" data-action="help-footer" class="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-3.5 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-600">
                <i data-lucide="message-circle" class="h-4 w-4"></i>
                <span class="sm:hidden">Help</span>
                <span class="hidden sm:inline">Help WhatsApp ${SUPPORT_NUMBER_DISPLAY}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    `;

    const main = document.querySelector('main');
    if (main) {
      main.insertAdjacentElement('afterend', footer);
    } else {
      document.body.appendChild(footer);
    }

    // Footer help button - the lower/ footer nav is pinned to the bottom,
    // so its dropdown opens upward to avoid being clipped.
    footer.querySelector('[data-action="help-footer"]')?.addEventListener('click', function (e) {
      e.preventDefault();
      showHelpDropdown(this, 'up');
    });
  };

  const renderBackToTop = () => {
    const existing = document.getElementById('shhub-back-to-top');
    if (existing) return;

    const btn = document.createElement('button');
    btn.id = 'shhub-back-to-top';
    btn.className = 'back-to-top inline-flex h-10 w-10 items-center justify-center rounded-xl bg-primary text-white shadow-lg hover:brightness-95 focus:outline-none focus:ring-4 focus:ring-primary/40';
    btn.setAttribute('aria-label', 'Back to top');
    btn.innerHTML = '<i data-lucide="arrow-up" class="h-5 w-5"></i>';
    btn.addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    document.body.appendChild(btn);
    refreshIcons();

    let ticking = false;
    window.addEventListener('scroll', () => {
      if (!ticking) {
        window.requestAnimationFrame(() => {
          btn.classList.toggle('visible', window.scrollY > 400);
          ticking = false;
        });
        ticking = true;
      }
    }, { passive: true });
  };

  const registerServiceWorker = () => {
    if (!('serviceWorker' in navigator)) return;

    let swRegistration = null;

    const showUpdatePrompt = () => {
      const existing = document.getElementById('shhub-sw-update-prompt');
      if (existing) existing.remove();

      const prompt = document.createElement('div');
      prompt.id = 'shhub-sw-update-prompt';
      prompt.className = 'fixed top-4 right-4 z-[90] max-w-sm';
      prompt.style.animation = 'slide-in-down 0.3s cubic-bezier(0.16, 1, 0.3, 1) forwards';
      prompt.innerHTML =
        '<div class="floating-footer-card rounded-2xl p-4 shadow-xl">' +
          '<div class="flex items-start gap-3">' +
            '<div class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-white">' +
              '<i data-lucide="refresh-cw" class="h-4 w-4"></i>' +
            '</div>' +
            '<div class="min-w-0 flex-1">' +
              '<p class="text-sm font-semibold text-slate-900 dark:text-white">New version available</p>' +
              '<p class="mt-0.5 text-xs text-slate-500 dark:text-slate-400">An update is ready. Refresh to get the latest features.</p>' +
            '</div>' +
          '</div>' +
          '<div class="mt-3 flex items-center justify-end gap-2">' +
            '<button type="button" data-sw-update-dismiss class="rounded-xl border border-slate-200/70 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 dark:border-slate-700/70 dark:bg-slate-950/50 dark:text-slate-200 dark:hover:bg-slate-950/70">Later</button>' +
            '<button type="button" data-sw-update-now class="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3 py-1.5 text-xs font-medium text-white shadow-sm transition hover:brightness-95">' +
              '<i data-lucide="refresh-cw" class="h-3.5 w-3.5"></i> Update Now' +
            '</button>' +
          '</div>' +
        '</div>';

      document.body.appendChild(prompt);
      refreshIcons();

      prompt.querySelector('[data-sw-update-dismiss]').addEventListener('click', () => prompt.remove());
      prompt.querySelector('[data-sw-update-now]').addEventListener('click', () => {
        prompt.remove();
        if (swRegistration && swRegistration.waiting) {
          swRegistration.waiting.postMessage({ type: 'SKIP_WAITING' });
          window.location.reload();
        }
      });
    };

    // Reload the page when a waiting SW takes control (e.g. from another tab)
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      window.location.reload();
    });

    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').then((reg) => {
        swRegistration = reg;

        // If a new SW is already waiting, show the prompt immediately
        if (reg.waiting) {
          showUpdatePrompt();
        }

        // Listen for a new SW being installed
        reg.addEventListener('updatefound', () => {
          const newWorker = reg.installing;
          if (!newWorker) return;
          newWorker.addEventListener('statechange', () => {
            // When the new SW finishes installing and is now waiting,
            // and there's an active controller (not first install), show the prompt
            if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
              showUpdatePrompt();
            }
          });
        });
      }).catch((err) => {
        logDevError('SW registration', err);
      });
    });
  };

  const init = () => {
    if (document.body?.dataset?.requiresAuth === 'true') requireAuth();
    // Defensive cleanup: remove any leftover help dropdown/legacy overlay from
    // a previous session that could otherwise block all page clicks.
    removeHelpDropdown();
    const activeUser = getUser();
    if (activeUser) setUser(activeUser);
    renderNavbar();
    renderFooter();
    renderBackToTop();
    registerServiceWorker();
    // Show any toast that was queued before a page navigation (e.g. after login).
    showPendingToast();
    // Refresh icons with retry mechanism for better reliability
    refreshIcons();
    setTimeout(() => {
      refreshIcons();
    }, 150);
  };

  window.SHHub = {
    getUser,
    setUser,
    logout,
    requireAuth,
    logDevError,
    getUserFriendlyErrorMessage,
    isNetworkError,
    withLoading,
    escapeHtml,
    applyTheme,
    toggleTheme,
    refreshIcons,
    showToast,
    showToastAfterRedirect,
    getAllServices,
    getServiceById,
    createService,
    addServiceToLocalCache,
    getMyServices,
    deleteService,
    updateService,
    updateProfile,
    getAllReviews,
    getReviewsForUser,
    getRatingSummaryForUser,
    addReview,
    deleteReview,
    findUserByEmailLocal,
    getUserByIdLocal,
    getFavorites,
    isFavorite,
    toggleFavorite,
    getAdminStatsLocal,
    getAdminUsersLocal,
    getAdminServicesLocal,
    getAdminReviewsLocal,
    setUserAdminLocal,
    setUserSuspendedLocal,
    adminDeleteUserLocal,
    adminDeleteServiceLocal,
    adminDeleteReviewLocal,
    resetLocalDemoData,
    formatKES,
    normalizeKenyanPhone,
    toWhatsAppNumber,
    getApiBaseUrl,
    setApiBaseUrl,
    getGoogleClientId,
    setGoogleClientId,
    isApiMode,
    apiLogin,
    apiRegister,
    apiGoogleAuth,
    apiCheckEmailExists,
    apiGetProfile,
    apiUpdateProfile,
    apiUpdatePassword,
    apiGetUserById,
    apiGetServices,
    apiGetServiceById,
    apiGetMyServices,
    apiCreateService,
    apiUpdateService,
    apiDeleteService,
    apiGetReviewsForUser,
    apiCreateReview,
    apiDeleteReview,
    apiCreateReport,
    apiCreateJob,
    apiGetMyJobs,
    apiGetMyJobSummary,
    apiUpdateJobStatus,
    apiGetAdminStats,
    apiGetAdminUsers,
    apiGetAdminServices,
    apiGetAdminReviews,
    apiSetUserAdmin,
    apiSetUserSuspended,
    apiAdminDeleteUser,
    apiAdminDeleteService,
    apiAdminDeleteReview,
    showConfirmModal,
    confirmDelete,
    showPromptModal,
  };

  document.addEventListener('DOMContentLoaded', init);
})();
