document.addEventListener('DOMContentLoaded', () => {
    const servicesGrid = document.getElementById('services-grid');
    const searchInput = document.getElementById('search');
    const categorySelect = document.getElementById('category');
    const sortSelect = document.getElementById('sort');
    const clearBtn = document.getElementById('clear-filters');
    const resultCount = document.getElementById('result-count');
    const listingFilterButtons = Array.from(document.querySelectorAll('[data-listing-filter]'));
    const quickCategoryButtons = Array.from(document.querySelectorAll('[data-quick-category]'));
    const DEFAULT_SORT = 'newest';
    const VALID_SORTS = new Set(['newest', 'rating-desc', 'price-asc', 'price-desc', 'title-asc']);
    let activeListingFilter = 'all';
    let latestRequestId = 0;
    const apiRatingsCache = new Map();

    const BROWSE_CACHE_KEY = 'shhub_browse_cache';
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

    const CATEGORY_ICONS = {
        'Tutoring': 'book-open',
        'Assignment Help': 'file-edit',
        'Graphic Design': 'palette',
        'Programming Help': 'code-2',
        'CV Writing': 'file-text',
        'Phone Repair': 'smartphone',
        'Electronics': 'cpu',
        'Furniture': 'armchair',
        'Photography': 'camera',
        'Other': 'sparkles',
    };

    const getCategoryIcon = (category) => CATEGORY_ICONS[String(category ?? '').trim()] || 'tag';

    // Security: Escape HTML to prevent XSS attacks
    const escapeHtml = (unsafe) => {
        return String(unsafe ?? '')
            .replace(/&/g, '\x26amp;')
            .replace(/</g, '\x26lt;')
            .replace(/>/g, '\x26gt;')
            .replace(/"/g, '\x26quot;')
            .replace(/'/g, '\x26#039;');
    };

    // Performance: Debounce search input
    const debounce = (func, wait) => {
        let timeout;
        return (...args) => {
            clearTimeout(timeout);
            timeout = setTimeout(() => func.apply(this, args), wait);
        };
    };

    const getServiceRatingSummary = (service) => {
        const providerId = String(service?.user?._id ?? service?.user ?? '').trim();
        if (!providerId) return { average: 0, count: 0 };
        if (window.SHHub?.isApiMode?.() && apiRatingsCache.has(providerId)) {
            return apiRatingsCache.get(providerId);
        }
        return window.SHHub?.getRatingSummaryForUser?.(providerId) ?? { average: 0, count: 0 };
    };

    const getServiceCreatedAtValue = (service) => {
        const timestamp = new Date(service?.createdAt ?? 0).getTime();
        return Number.isFinite(timestamp) ? timestamp : 0;
    };

    const sortServices = (services, sortBy = DEFAULT_SORT) => {
        const items = Array.isArray(services) ? [...services] : [];
        const ratingCache = new Map();

        const getRating = (service) => {
            const providerId = String(service?.user?._id ?? service?.user ?? '').trim();
            if (!providerId) return { average: 0, count: 0 };
            if (window.SHHub?.isApiMode?.() && apiRatingsCache.has(providerId)) {
                return apiRatingsCache.get(providerId);
            }
            if (!ratingCache.has(providerId)) {
                ratingCache.set(providerId, window.SHHub?.getRatingSummaryForUser?.(providerId) ?? { average: 0, count: 0 });
            }
            return ratingCache.get(providerId);
        };

        const getTitle = (service) => String(service?.title ?? '').trim().toLowerCase();
        const getPrice = (service) => Number(service?.price ?? 0) || 0;
        const newestFirst = (a, b) => getServiceCreatedAtValue(b) - getServiceCreatedAtValue(a) || getTitle(a).localeCompare(getTitle(b));

        switch (sortBy) {
            case 'price-asc':
                return items.sort((a, b) => getPrice(a) - getPrice(b) || newestFirst(a, b));
            case 'price-desc':
                return items.sort((a, b) => getPrice(b) - getPrice(a) || newestFirst(a, b));
            case 'title-asc':
                return items.sort((a, b) => getTitle(a).localeCompare(getTitle(b)) || newestFirst(a, b));
            case 'rating-desc':
                return items.sort((a, b) => {
                    const ratingA = getRating(a);
                    const ratingB = getRating(b);
                    const averageDiff = Number(ratingB.average ?? 0) - Number(ratingA.average ?? 0);
                    if (averageDiff) return averageDiff;
                    const countDiff = Number(ratingB.count ?? 0) - Number(ratingA.count ?? 0);
                    if (countDiff) return countDiff;
                    return newestFirst(a, b);
                });
            case 'newest':
            default:
                return items.sort(newestFirst);
        }
    };

    const renderServiceCard = (service) => {
        const listingType = service?.listingType === 'buyer' ? 'buyer' : 'seller';
        const provider = service?.user ?? {};
        const rawProviderName = provider.name ?? 'Student';
        const providerName = escapeHtml(rawProviderName);
        const providerUniversity = escapeHtml(provider.university ?? 'Campus');
        const providerImage = escapeHtml(provider.image ?? `https://i.pravatar.cc/150?u=${encodeURIComponent(provider.email ?? providerName)}`);
        const rawContactInfo = String(service?.contactInfo ?? '').trim();
        const whatsappNumber = window.SHHub?.toWhatsAppNumber?.(rawContactInfo) || '';
        const providerId = String(provider._id ?? '');
        const ratingSummary = getServiceRatingSummary(service);
        const ratingHtml = ratingSummary.count > 0
            ? `<span class="inline-flex items-center gap-1 rounded-lg bg-amber-500/10 px-2 py-0.5 text-xs font-semibold text-amber-700 dark:bg-amber-400/15 dark:text-amber-300"><i data-lucide="star" class="h-3 w-3 fill-amber-500 text-amber-500"></i>${ratingSummary.average.toFixed(1)} <span class="font-normal opacity-75">(${ratingSummary.count})</span></span>`
            : `<span class="inline-flex items-center rounded-lg bg-slate-200/70 px-2 py-0.5 text-[11px] font-medium text-slate-500 dark:bg-slate-700/60 dark:text-slate-400">New</span>`;
        const modeLabel = listingType === 'buyer' ? 'Request' : 'Offer';
        const modeClasses = listingType === 'buyer'
            ? 'bg-amber-500/10 text-amber-700 ring-1 ring-amber-500/25 dark:bg-amber-400/15 dark:text-amber-300'
            : 'bg-emerald-500/10 text-emerald-700 ring-1 ring-emerald-500/25 dark:bg-emerald-400/15 dark:text-emerald-300';
        const amountLabel = listingType === 'buyer' ? 'Budget' : 'Price';
        const amountValue = window.SHHub?.formatKES?.(service.price) ?? `KES ${Number(service.price ?? 0).toLocaleString('en-KE')}`;
        const whatsappText = listingType === 'buyer'
            ? `Hi ${rawProviderName}, I can help with your request: ${service.title}`
            : `Hi ${rawProviderName}, I'm interested in your service: ${service.title}`;
        const actionText = listingType === 'buyer' ? 'Offer Help' : 'Chat';
        const isFav = window.SHHub?.isFavorite?.(service._id);
        const favClass = isFav ? 'fill-rose-500 text-rose-500' : 'text-slate-400 group-hover/fav:text-rose-500';
        const categoryIcon = getCategoryIcon(service.category);

        return `
        <article class="service-card card-hover group flex flex-col justify-between rounded-2xl p-5 sm:p-6">
            <div>
                <!-- Zone 1: Top Meta Row -->
                <div class="flex items-center justify-between gap-2">
                    <div class="flex flex-wrap items-center gap-1.5 min-w-0">
                        <span class="service-pill inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold">
                            <i data-lucide="${categoryIcon}" class="h-3.5 w-3.5 shrink-0"></i>
                            <span class="truncate">${escapeHtml(service.category)}</span>
                        </span>
                        <span class="${modeClasses} shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold">${modeLabel}</span>
                    </div>
                    <div class="flex shrink-0 items-center gap-1">
                        <button type="button" data-action="toggle-fav" data-id="${service._id}" class="group/fav inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-rose-50 dark:hover:bg-rose-500/10" title="Save to favorites" aria-label="Save to favorites">
                            <i data-lucide="heart" class="h-4 w-4 ${favClass} transition-colors"></i>
                        </button>
                        <a href="https://wa.me/?text=${encodeURIComponent('Check out this service on Student Hustle Hub:\n📌 ' + service.title + '\n💰 ' + amountValue + '\n🔗 https://student-hustle-hub.vercel.app/service.html?id=' + service._id)}" target="_blank" class="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200" title="Share on WhatsApp" aria-label="Share on WhatsApp" rel="noopener noreferrer">
                            <i data-lucide="share-2" class="h-4 w-4"></i>
                        </a>
                    </div>
                </div>

                <!-- Zone 2: Title & Description -->
                <a href="service.html?id=${service._id}" class="mt-4 block">
                    <h3 class="line-clamp-2 text-[17px] font-bold leading-snug tracking-tight text-slate-900 transition-colors group-hover:text-primary dark:text-white dark:group-hover:text-teal-300">
                        ${escapeHtml(service.title)}
                    </h3>
                </a>
                <p class="mt-2 line-clamp-3 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                    ${escapeHtml(service.description)}
                </p>
            </div>

            <div class="mt-5 space-y-4">
                <!-- Zone 3: Provider Trust Strip -->
                <a href="profile.html?id=${providerId}" class="group/profile flex items-center justify-between gap-2.5 rounded-xl bg-slate-50/90 p-2.5 ring-1 ring-slate-200/60 transition hover:bg-slate-100/80 dark:bg-slate-800/50 dark:ring-slate-700/60 dark:hover:bg-slate-800">
                    <div class="flex items-center gap-2.5 min-w-0">
                        <img src="${providerImage}" alt="${providerName}" class="service-avatar h-9 w-9 shrink-0 rounded-full" loading="lazy" decoding="async" width="36" height="36">
                        <div class="min-w-0">
                            <p class="truncate text-xs font-bold text-slate-900 transition-colors group-hover/profile:text-primary dark:text-white dark:group-hover/profile:text-teal-300">${providerName}</p>
                            <p class="truncate text-[11px] text-slate-500 dark:text-slate-400">${providerUniversity}</p>
                        </div>
                    </div>
                    <div class="shrink-0">
                        ${ratingHtml}
                    </div>
                </a>

                <!-- Zone 4: Price & Primary Actions -->
                <div class="flex items-center justify-between gap-3 border-t border-slate-200/70 pt-3.5 dark:border-slate-800">
                    <div class="min-w-0">
                        <p class="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">${amountLabel}</p>
                        <p class="truncate text-lg font-extrabold tracking-tight text-slate-900 dark:text-white">${amountValue}</p>
                    </div>
                    <div class="flex shrink-0 items-center gap-2">
                        ${whatsappNumber ? `<a href="https://wa.me/${whatsappNumber}?text=${encodeURIComponent(whatsappText)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-500/20 dark:border-emerald-400/25 dark:bg-emerald-500/15 dark:text-emerald-300 dark:hover:bg-emerald-500/25" title="Chat on WhatsApp">
                            <i data-lucide="message-circle" class="h-3.5 w-3.5"></i>
                            ${actionText}
                        </a>` : ''}
                        <a href="service.html?id=${service._id}" class="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-xs font-semibold text-white shadow-sm shadow-primary/20 transition hover:brightness-110">
                            View
                            <i data-lucide="arrow-right" class="h-3.5 w-3.5"></i>
                        </a>
                    </div>
                </div>
            </div>
        </article>
        `;
    };

    const updateUrlWithFilters = () => {
        const params = new URLSearchParams();
        const keyword = searchInput?.value.trim() ?? '';
        const category = categorySelect?.value ?? '';
        const sort = VALID_SORTS.has(sortSelect?.value ?? '') ? sortSelect.value : DEFAULT_SORT;

        if (keyword) params.set('q', keyword);
        if (category) params.set('category', category);
        if (activeListingFilter !== 'all') params.set('type', activeListingFilter);
        if (sort !== DEFAULT_SORT) params.set('sort', sort);

        const queryString = params.toString();
        const newUrl = queryString ? `${window.location.pathname}?${queryString}` : window.location.pathname;
        // Use replaceState to avoid polluting browser history on every keystroke
        window.history.replaceState({ path: newUrl }, '', newUrl);
    };

    async function fetchServices() {
        const requestId = ++latestRequestId;
        const keyword = searchInput?.value.trim().toLowerCase() ?? '';
        const category = categorySelect?.value ?? '';
        const sortBy = VALID_SORTS.has(sortSelect?.value ?? '') ? sortSelect.value : DEFAULT_SORT;

        // Performance: Load from cache first for an "instant" feel
        const cachedData = localStorage.getItem(BROWSE_CACHE_KEY);
        if (cachedData && !keyword && !category && activeListingFilter === 'all') {
            try {
                const parsed = JSON.parse(cachedData);
                if (Array.isArray(parsed) && parsed.length > 0) {
                    const sortedCache = sortServices(parsed, sortBy);
                    servicesGrid.innerHTML = sortedCache.map(renderServiceCard).join('');
                    if (resultCount) {
                        resultCount.innerText = `${sortedCache.length} result${sortedCache.length === 1 ? '' : 's'}`;
                    }
                    window.SHHub?.refreshIcons?.();
                    // Retry icon refresh after a brief delay
                    setTimeout(() => window.SHHub?.refreshIcons?.(), 100);
                }
            } catch (e) { window.SHHub?.logDevError?.('Browse cache parse', e); }
        }

        // Modern Skeleton Loading mirroring 4-zone card structure
        if (!servicesGrid.innerHTML || servicesGrid.innerHTML.includes('Loading')) {
            const skeletonCard = `
                <div class="service-card flex flex-col justify-between rounded-2xl p-5 sm:p-6 animate-pulse">
                    <div>
                        <div class="flex items-center justify-between gap-2">
                            <div class="flex gap-1.5">
                                <div class="h-6 w-24 rounded-full bg-slate-200 dark:bg-slate-800"></div>
                                <div class="h-6 w-14 rounded-full bg-slate-200 dark:bg-slate-800"></div>
                            </div>
                            <div class="flex gap-1">
                                <div class="h-7 w-7 rounded-lg bg-slate-200 dark:bg-slate-800"></div>
                                <div class="h-7 w-7 rounded-lg bg-slate-200 dark:bg-slate-800"></div>
                            </div>
                        </div>
                        <div class="mt-4 space-y-2.5">
                            <div class="h-5 w-4/5 rounded-lg bg-slate-200 dark:bg-slate-800"></div>
                            <div class="h-3.5 w-full rounded bg-slate-200 dark:bg-slate-800"></div>
                            <div class="h-3.5 w-2/3 rounded bg-slate-200 dark:bg-slate-800"></div>
                        </div>
                    </div>
                    <div class="mt-5 space-y-4">
                        <div class="flex items-center gap-2.5 rounded-xl bg-slate-100 p-2.5 dark:bg-slate-800/60">
                            <div class="h-9 w-9 rounded-full bg-slate-200 dark:bg-slate-700"></div>
                            <div class="flex-1 space-y-1.5">
                                <div class="h-3 w-24 rounded bg-slate-200 dark:bg-slate-700"></div>
                                <div class="h-2.5 w-16 rounded bg-slate-200 dark:bg-slate-700"></div>
                            </div>
                        </div>
                        <div class="flex items-center justify-between border-t border-slate-200/70 pt-3.5 dark:border-slate-800">
                            <div class="space-y-1.5">
                                <div class="h-2.5 w-10 rounded bg-slate-200 dark:bg-slate-800"></div>
                                <div class="h-5 w-20 rounded bg-slate-200 dark:bg-slate-800"></div>
                            </div>
                            <div class="flex gap-2">
                                <div class="h-8 w-16 rounded-xl bg-slate-200 dark:bg-slate-800"></div>
                                <div class="h-8 w-16 rounded-xl bg-slate-200 dark:bg-slate-800"></div>
                            </div>
                        </div>
                    </div>
                </div>
            `;
            servicesGrid.innerHTML = Array(6).fill(skeletonCard).join('');
        }

        // await sleep(50); // Removed artificial delay for faster local loading
        updateUrlWithFilters();

        // Load local services immediately for instant display
        let services = window.SHHub?.getAllServices?.() ?? [];

        // If API is configured, try to fetch fresh data in the background
        if (window.SHHub?.isApiMode?.() && window.SHHub?.apiGetServices) {
            try {
                const apiServices = await window.SHHub.apiGetServices({
                    keyword,
                    category,
                    listingType: activeListingFilter === 'all' ? '' : activeListingFilter,
                });

                if (requestId !== latestRequestId) return;

                if (Array.isArray(apiServices) && apiServices.length > 0) {
                    services = apiServices;
                    // Update cache if this was a general browse (no filters)
                    if (!keyword && !category && activeListingFilter === 'all') {
                        localStorage.setItem(BROWSE_CACHE_KEY, JSON.stringify(services));
                    }
                }
            } catch (error) {
                if (requestId !== latestRequestId) return;
                window.SHHub?.logDevError?.('fetchServices API', error);
                // Silently fall back to local services already loaded above
            }
        }

        services = Array.isArray(services) ? services : [];

        // Fetch rating summaries for all unique providers in parallel
        if (window.SHHub?.isApiMode?.() && window.SHHub?.apiGetReviewsForUser && services.length > 0) {
            const providerIds = [...new Set(services.map(s => String(s?.user?._id ?? s?.user ?? '').trim()).filter(Boolean))];
            const uncachedProviderIds = providerIds.filter(id => !apiRatingsCache.has(id));
            if (uncachedProviderIds.length > 0) {
                await Promise.allSettled(uncachedProviderIds.map(async (providerId) => {
                    try {
                        const reviews = await window.SHHub.apiGetReviewsForUser(providerId);
                        const safeReviews = Array.isArray(reviews) ? reviews : [];
                        const count = safeReviews.length;
                        if (count > 0) {
                            const total = safeReviews.reduce((sum, r) => sum + Number(r?.rating ?? 0), 0);
                            apiRatingsCache.set(providerId, { average: total / count, count });
                        } else {
                            apiRatingsCache.set(providerId, { average: 0, count: 0 });
                        }
                    } catch (e) {
                        window.SHHub?.logDevError?.(`fetchReviews for provider ${providerId}`, e);
                    }
                }));
            }
        }

        services = sortServices(services, sortBy);

        if (resultCount) {
            resultCount.innerText = `${services.length} result${services.length === 1 ? '' : 's'}`;
        }

        if (services.length === 0) {
            const isFiltering = keyword || category || activeListingFilter !== 'all';
            const emptyStateHtml = isFiltering
                ? `
                    <div class="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-900/5 text-slate-600 dark:bg-white/10 dark:text-slate-200">
                        <i data-lucide="search-x" class="h-5 w-5"></i>
                    </div>
                    <p class="mt-4 font-medium">No services found</p>
                    <p class="mt-1 text-slate-500 dark:text-slate-400">Try a different keyword or category.</p>
                `
                : `
                    <div class="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary dark:bg-primary/20">
                        <i data-lucide="sparkles" class="h-5 w-5"></i>
                    </div>
                    <p class="mt-4 font-medium">The marketplace is ready!</p>
                    <p class="mt-1 text-slate-500 dark:text-slate-400">Be the first to post a service and get started.</p>
                    <a href="create-service.html" class="mt-5 inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-medium text-white shadow-sm transition hover:brightness-95">
                        <i data-lucide="plus-circle" class="h-4 w-4"></i>
                        Post a service
                    </a>
                `;
            servicesGrid.innerHTML = `
                <div class="glass rounded-2xl p-10 text-center text-sm text-slate-600 dark:text-slate-300 md:col-span-2 lg:col-span-3">${emptyStateHtml}</div>
            `;
            window.SHHub?.refreshIcons?.();
            return;
        }

        servicesGrid.innerHTML = services.map(renderServiceCard).join('');

        window.SHHub?.refreshIcons?.();
        // Retry icon refresh after a brief delay to ensure icons render properly
        setTimeout(() => window.SHHub?.refreshIcons?.(), 100);
    }

    const updateQuickCategoryUI = (categoryValue) => {
        const current = String(categoryValue ?? '');
        quickCategoryButtons.forEach((button) => {
            const val = button.getAttribute('data-quick-category') ?? '';
            const isActive = val === current;
            button.classList.toggle('bg-primary', isActive);
            button.classList.toggle('border-primary', isActive);
            button.classList.toggle('text-white', isActive);
            button.classList.toggle('shadow-sm', isActive);
            button.classList.toggle('bg-white/90', !isActive);
            button.classList.toggle('border-slate-200/80', !isActive);
            button.classList.toggle('text-slate-600', !isActive);
            button.classList.toggle('dark:bg-slate-900/70', !isActive);
            button.classList.toggle('dark:border-slate-700/80', !isActive);
            button.classList.toggle('dark:text-slate-300', !isActive);
        });
    };

    const updateListingFilterUI = (filterValue) => {
        activeListingFilter = filterValue;
        listingFilterButtons.forEach((button) => {
            const buttonFilter = button.getAttribute('data-listing-filter');
            const isActive = buttonFilter === filterValue;
            button.setAttribute('aria-pressed', String(isActive));
            button.classList.toggle('bg-primary', isActive);
            button.classList.toggle('text-white', isActive);
            button.classList.toggle('shadow-sm', isActive);
            button.classList.toggle('text-slate-600', !isActive);
            button.classList.toggle('hover:text-slate-900', !isActive);
            button.classList.toggle('dark:text-slate-300', !isActive);
            button.classList.toggle('dark:hover:text-white', !isActive);
        });
    };

    const applyFiltersFromUrl = () => {
        const params = new URLSearchParams(window.location.search);
        if (searchInput) searchInput.value = params.get('q') || '';
        if (categorySelect) categorySelect.value = params.get('category') || '';
        updateQuickCategoryUI(categorySelect?.value ?? '');
        if (sortSelect) {
            const sortValue = params.get('sort') || DEFAULT_SORT;
            sortSelect.value = VALID_SORTS.has(sortValue) ? sortValue : DEFAULT_SORT;
        }
        const listingType = params.get('type') || 'all';
        updateListingFilterUI(listingType);
    };

    const init = () => {
        applyFiltersFromUrl();
        fetchServices();

        // Add clear button inside search input
        if (searchInput) {
            const searchWrapper = searchInput.parentElement;
            searchWrapper.style.position = 'relative';

            const clearBtn = document.createElement('button');
            clearBtn.type = 'button';
            clearBtn.className = 'absolute right-2.5 top-1/2 -translate-y-1/2 hidden items-center justify-center h-6 w-6 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-200/70 dark:hover:bg-slate-700/60 dark:hover:text-slate-200 transition';
            clearBtn.setAttribute('aria-label', 'Clear search');
            clearBtn.innerHTML = '<i data-lucide="x" class="h-3.5 w-3.5"></i>';
            clearBtn.addEventListener('click', () => {
                searchInput.value = '';
                clearBtn.classList.add('hidden');
                fetchServices();
                searchInput.focus();
            });
            searchWrapper.appendChild(clearBtn);

            searchInput.addEventListener('input', () => {
                clearBtn.classList.toggle('hidden', !searchInput.value.trim());
            });
            // Initial state
            clearBtn.classList.toggle('hidden', !searchInput.value.trim());
            window.SHHub?.refreshIcons?.();
        }

        searchInput?.addEventListener('input', debounce(fetchServices, 300));
        categorySelect?.addEventListener('change', () => {
            updateQuickCategoryUI(categorySelect.value);
            fetchServices();
        });
        quickCategoryButtons.forEach((button) => {
            button.addEventListener('click', () => {
                const cat = button.getAttribute('data-quick-category') ?? '';
                if (categorySelect) categorySelect.value = cat;
                updateQuickCategoryUI(cat);
                fetchServices();
            });
        });
        sortSelect?.addEventListener('change', fetchServices);
        listingFilterButtons.forEach((button) => {
            button.addEventListener('click', () => {
                const filter = button.getAttribute('data-listing-filter') || 'all';
                updateListingFilterUI(filter);
                fetchServices();
            });
        });
        clearBtn?.addEventListener('click', () => {
            if (searchInput) searchInput.value = '';
            if (categorySelect) categorySelect.value = '';
            if (sortSelect) sortSelect.value = DEFAULT_SORT;
            updateQuickCategoryUI('');
            updateListingFilterUI('all');
            fetchServices();
        });
        window.addEventListener('popstate', () => {
            applyFiltersFromUrl();
            fetchServices();
        });

        servicesGrid.addEventListener('click', (e) => {
            const btn = e.target.closest('[data-action="toggle-fav"]');
            if (!btn) return;
            e.preventDefault();
            const id = btn.getAttribute('data-id');
            const added = window.SHHub?.toggleFavorite?.(id);

            const icon = btn.querySelector('i');
            if (added) {
                icon.classList.add('fill-rose-500', 'text-rose-500');
                icon.classList.remove('text-slate-400');
                window.SHHub?.showToast?.('Saved to favorites', 'success');
            } else {
                icon.classList.remove('fill-rose-500', 'text-rose-500');
                icon.classList.add('text-slate-400');
                window.SHHub?.showToast?.('Removed from favorites');
            }
        });
    };

    init();
});