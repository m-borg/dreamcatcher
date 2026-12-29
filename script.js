document.addEventListener('DOMContentLoaded', () => {
    const setupContainer = document.getElementById('setup-container');
    const dashboardContainer = document.getElementById('dashboard-container');
    const apiKeyInput = document.getElementById('api-key-input');
    const saveKeyBtn = document.getElementById('save-key-btn');
    const setupError = document.getElementById('setup-error');
    const movieGrid = document.getElementById('movie-grid');
    const statusMessage = document.getElementById('status-message');
    const sortSelect = document.getElementById('sort-select');
    const jpPosterToggle = document.getElementById('jp-poster-toggle');
    const filesizeToggle = document.getElementById('filesize-toggle');
    const durationToggle = document.getElementById('duration-toggle');
    const refreshBtn = document.getElementById('refresh-btn');
    const checkLinksBtn = document.getElementById('check-links-btn');
    const checkLinksLabel = document.getElementById('check-links-label');
    const scanStatus = document.getElementById('scan-status');
    const scanStatusText = document.getElementById('scan-status-text');
    const dismissScanStatus = document.getElementById('dismiss-scan-status');
    const settingsBtn = document.getElementById('settings-btn');
    const settingsModal = document.getElementById('settings-modal');
    const closeSettingsBtn = document.getElementById('close-settings-btn');
    const settingsApiKeyInput = document.getElementById('settings-api-key');
    const updateKeyBtn = document.getElementById('update-key-btn');
    const settingsMsg = document.getElementById('settings-msg');
    const clearCacheBtn = document.getElementById('clear-cache-btn');

    let allProcessedMovies = []; // Global array to hold movies for sorting
    let isJpPostersEnabled = false;
    let isFilesizeEnabled = false;
    let isDurationEnabled = false;
    let genreMap = {}; // Cache TMDB genre ids to names
    let activeGenres = new Set();
    let excludedGenres = new Set(); // Genres to hide (click active -> excluded)
    let deadFilterState = 'all'; // 'all' | 'only' | 'exclude'
    let isCheckingLinks = false;
    let currentProcessId = 0;
    let lastBookmarks = []; // Store bookmarks for quick reload
    let currentApiKey = '';
    let settingsCloseTimer = null;

    // Helper: validate TMDB API key
    async function validateTmdbKey(key) {
        if (!key) return false;
        try {
            const res = await fetch(`https://api.themoviedb.org/3/authentication?api_key=${encodeURIComponent(key)}`);
            if (!res.ok) return false;
            const data = await res.json();
            return data.success === true;
        } catch (e) {
            console.warn('Network error while validating TMDB key, proceeding tentatively', e);
            // Allow if offline / temporary network glitch
            return true;
        }
    }

    // 1. Check for TMDB API Key and Settings
    chrome.storage.local.get(['tmdbApiKey', 'jpPostersEnabled', 'filesizeEnabled', 'durationEnabled'], function (result) {
        if (result.jpPostersEnabled) {
            jpPosterToggle.checked = true;
            isJpPostersEnabled = true;
        }

        if (result.filesizeEnabled) {
            filesizeToggle.checked = true;
            isFilesizeEnabled = true;
            document.body.classList.add('show-filesize');
        }

        if (result.durationEnabled) {
            durationToggle.checked = true;
            isDurationEnabled = true;
            document.body.classList.add('show-duration');
        }

        if (result.tmdbApiKey) {
            currentApiKey = result.tmdbApiKey;
            loadDashboard(currentApiKey);
        } else {
            setupContainer.classList.remove('hidden');
        }
    });

    // 2. Handle Save Key on initial setup
    async function handleInitialSaveKey() {
        const key = apiKeyInput.value.trim();
        if (!key) {
            showSetupError('Please enter a TMDB API key.');
            return;
        }

        saveKeyBtn.disabled = true;
        saveKeyBtn.textContent = 'Verifying...';
        setupError.classList.add('hidden');

        const isValid = await validateTmdbKey(key);
        saveKeyBtn.disabled = false;
        saveKeyBtn.textContent = 'Save Key';

        if (!isValid) {
            showSetupError('Invalid TMDB API key. Please verify your v3 API key.');
            return;
        }

        chrome.storage.local.set({ tmdbApiKey: key }, function () {
            currentApiKey = key;
            setupContainer.classList.add('hidden');
            loadDashboard(key);
        });
    }

    saveKeyBtn.addEventListener('click', handleInitialSaveKey);
    apiKeyInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') handleInitialSaveKey();
    });

    function showSetupError(msg) {
        setupError.textContent = msg;
        setupError.classList.remove('hidden');
    }

    // Handle Japanese Poster Toggle
    jpPosterToggle.addEventListener('change', (e) => {
        isJpPostersEnabled = e.target.checked;
        chrome.storage.local.set({ jpPostersEnabled: isJpPostersEnabled }, () => {
            if (currentApiKey) {
                processBookmarks(lastBookmarks, currentApiKey);
            }
        });
    });

    // Handle Filesize Toggle
    filesizeToggle.addEventListener('change', (e) => {
        isFilesizeEnabled = e.target.checked;
        document.body.classList.toggle('show-filesize', isFilesizeEnabled);
        chrome.storage.local.set({ filesizeEnabled: isFilesizeEnabled });
    });

    // Handle Duration Toggle
    durationToggle.addEventListener('change', (e) => {
        isDurationEnabled = e.target.checked;
        document.body.classList.toggle('show-duration', isDurationEnabled);
        chrome.storage.local.set({ durationEnabled: isDurationEnabled });
    });

    // Handle Refresh Button
    refreshBtn.addEventListener('click', () => {
        if (currentApiKey) {
            loadDashboard(currentApiKey);
        }
    });

    // Handle Check 404s Button
    checkLinksBtn.addEventListener('click', () => {
        checkAllLinks();
    });

    dismissScanStatus.addEventListener('click', () => {
        scanStatus.classList.add('hidden');
    });

    function showScanStatus(text, variant = '') {
        scanStatusText.textContent = text;
        scanStatus.className = `scan-status${variant ? ` ${variant}` : ''}`;
        scanStatus.classList.remove('hidden');
    }

    function closeSettingsModal() {
        if (settingsCloseTimer) {
            clearTimeout(settingsCloseTimer);
            settingsCloseTimer = null;
        }
        settingsModal.classList.add('hidden');
    }

    // Settings Modal Handlers
    settingsBtn.addEventListener('click', () => {
        if (settingsCloseTimer) {
            clearTimeout(settingsCloseTimer);
            settingsCloseTimer = null;
        }
        settingsApiKeyInput.value = currentApiKey || '';
        hideSettingsFeedback();
        settingsModal.classList.remove('hidden');
    });

    closeSettingsBtn.addEventListener('click', closeSettingsModal);

    settingsModal.addEventListener('click', (e) => {
        if (e.target === settingsModal) {
            closeSettingsModal();
        }
    });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && !settingsModal.classList.contains('hidden')) {
            closeSettingsModal();
        }
    });

    async function handleUpdateKey() {
        const key = settingsApiKeyInput.value.trim();
        if (!key) {
            showSettingsFeedback('API key cannot be empty.', 'error');
            return;
        }

        updateKeyBtn.disabled = true;
        updateKeyBtn.textContent = 'Validating...';

        const isValid = await validateTmdbKey(key);
        updateKeyBtn.disabled = false;
        updateKeyBtn.textContent = 'Save Key';

        if (!isValid) {
            showSettingsFeedback('Invalid TMDB API key.', 'error');
            return;
        }

        chrome.storage.local.set({ tmdbApiKey: key }, () => {
            currentApiKey = key;
            showSettingsFeedback('TMDB API Key updated successfully!', 'success');
            if (settingsCloseTimer) clearTimeout(settingsCloseTimer);
            settingsCloseTimer = setTimeout(() => {
                settingsCloseTimer = null;
                settingsModal.classList.add('hidden');
                loadDashboard(currentApiKey);
            }, 800);
        });
    }

    updateKeyBtn.addEventListener('click', handleUpdateKey);
    settingsApiKeyInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') handleUpdateKey();
    });

    clearCacheBtn.addEventListener('click', () => {
        chrome.storage.local.remove(['movieCacheV6_en', 'movieCacheV6_jp'], () => {
            showSettingsFeedback('Metadata and poster cache cleared!', 'success');
            if (settingsCloseTimer) clearTimeout(settingsCloseTimer);
            settingsCloseTimer = setTimeout(() => {
                settingsCloseTimer = null;
                settingsModal.classList.add('hidden');
                if (currentApiKey) {
                    loadDashboard(currentApiKey);
                }
            }, 800);
        });
    });

    function showSettingsFeedback(text, type) {
        settingsMsg.textContent = text;
        settingsMsg.className = `settings-feedback ${type}`;
        settingsMsg.classList.remove('hidden');
    }

    function hideSettingsFeedback() {
        settingsMsg.classList.add('hidden');
        settingsMsg.textContent = '';
    }

    // 3. Main Dashboard Load Function
    function loadDashboard(apiKey) {
        dashboardContainer.classList.remove('hidden');
        statusMessage.classList.add('hidden');
        statusMessage.innerHTML = '';

        // Search for 'mv' or 'movies' bookmarks folder (case-insensitive)
        chrome.bookmarks.getTree(function (tree) {
            let foundFolder = null;

            function findFolder(nodes) {
                for (let node of nodes) {
                    if (!node.url && node.title) {
                        const titleLower = node.title.trim().toLowerCase();
                        if (titleLower === 'mv' || titleLower === 'movies') {
                            foundFolder = node;
                            return;
                        }
                    }
                    if (node.children) {
                        findFolder(node.children);
                        if (foundFolder) return;
                    }
                }
            }

            findFolder(tree);

            if (foundFolder) {
                chrome.bookmarks.getSubTree(foundFolder.id, function (results) {
                    let allBookmarks = [];

                    function extractBookmarks(nodes) {
                        for (let node of nodes) {
                            if (node.url) {
                                allBookmarks.push(node);
                            }
                            if (node.children) {
                                extractBookmarks(node.children);
                            }
                        }
                    }

                    if (results && results[0] && results[0].children) {
                        extractBookmarks(results[0].children);
                    }

                    lastBookmarks = allBookmarks;
                    processBookmarks(allBookmarks, apiKey);
                });
            } else {
                movieGrid.innerHTML = '';
                showStatusMessage(
                    'Bookmarks Folder Not Found',
                    'Could not find a bookmark folder named <strong>"mv"</strong> (or <strong>"Movies"</strong>). Please create this folder in your Chrome Bookmarks Bar, add your movie links to it, and click Refresh below.',
                    true
                );
            }
        });
    }

    function showStatusMessage(title, text, showRetry = false) {
        statusMessage.innerHTML = '';

        const h3 = document.createElement('h3');
        h3.textContent = title;
        statusMessage.appendChild(h3);

        const p = document.createElement('p');
        p.innerHTML = text; // Safe static or sanitized message
        statusMessage.appendChild(p);

        if (showRetry) {
            const retryBtn = document.createElement('button');
            retryBtn.textContent = 'Refresh Library';
            retryBtn.addEventListener('click', () => {
                if (currentApiKey) {
                    loadDashboard(currentApiKey);
                }
            });
            statusMessage.appendChild(retryBtn);
        }

        statusMessage.classList.remove('hidden');
    }

    // 4. Parse Title and Year from filename
    function cleanTitleText(str) {
        return str
            .replace(/[\._]/g, ' ')
            .replace(/[\(\[\{\)\]\}]/g, ' ')
            .replace(/\s+/g, ' ')
            .replace(/^[\s\-–—:]+|[\s\-–—:]+$/g, '')
            .trim();
    }

    function parseFilename(filename) {
        // Strip common movie video container extensions
        let clean = filename.replace(/\.(mkv|mp4|avi|mov|wmv|flv|webm|m4v)$/i, '');
        const maxYear = new Date().getFullYear() + 2;

        // Match 4-digit release years (1880-maxYear) bounded by delimiters or string ends
        // Uses lookahead so delimiter is not consumed and overlapping years work
        const allMatches = [...clean.matchAll(/(?:^|[\.\s\(\[\-_])((?:18|19|20)\d{2})(?=[\.\s\)\]\-_]|$)/g)];
        const yearMatches = allMatches.filter(m => {
            const y = parseInt(m[1], 10);
            return y >= 1880 && y <= maxYear;
        });

        let title = clean;
        let year = null;

        if (yearMatches.length > 0) {
            // Pick the last valid release year match (e.g. Blade Runner 2049 (2017) -> year 2017)
            const lastYearMatch = yearMatches[yearMatches.length - 1];
            let tentativeTitle = clean.substring(0, lastYearMatch.index + (lastYearMatch[0].length - lastYearMatch[1].length));
            let cleanedTitle = cleanTitleText(tentativeTitle);

            if (cleanedTitle.length > 0) {
                year = lastYearMatch[1];
                title = cleanedTitle;
            } else {
                // The filename itself is the year (e.g., "1917" or "2012")
                title = lastYearMatch[1];
                year = null;
            }
        } else {
            // No year found, strip everything from the first known release tag onward
            const tagRegex = /[\.\s\[\(_-](1080p|720p|2160p|4k|uhd|bluray|blu-ray|web[\.\s_-]?dl|web[\.\s_-]?rip|hdrip|dvdrip|remux|x264|x265|hevc|h264|aac|dts)(?=[\.\s\)\]_-]|$)/i;
            const tagMatch = clean.match(tagRegex);
            if (tagMatch && tagMatch.index > 0) {
                title = clean.substring(0, tagMatch.index);
            }
        }

        title = cleanTitleText(title);
        return { title, year };
    }

    // Normalize title for matching across scripts (Latin, accents, CJK, Korean, etc.)
    function normalizeMatchTitle(t) {
        if (!t) return '';
        return t.toLowerCase().replace(/&/g, 'and').replace(/[^\p{L}\p{N}]/gu, '');
    }

    // Pick best TMDB search result based on normalized title and release year (+/- 1 year)
    function findBestTmdbMatch(results, parsed) {
        let bestMatch = results[0];
        let bestScore = 0;
        const nParsedTitle = normalizeMatchTitle(parsed.title);

        for (let movie of results) {
            const matchTitle = nParsedTitle.length > 0 && (
                normalizeMatchTitle(movie.title) === nParsedTitle ||
                normalizeMatchTitle(movie.original_title) === nParsedTitle
            );

            let matchYear = false;
            if (movie.release_date && parsed.year) {
                const movieYear = parseInt(movie.release_date.substring(0, 4), 10);
                const pYear = parseInt(parsed.year, 10);
                if (!isNaN(movieYear) && !isNaN(pYear) && Math.abs(movieYear - pYear) <= 1) {
                    matchYear = true;
                }
            }

            let score = 0;
            if (matchTitle && matchYear) score = 3;
            else if (matchTitle) score = 2;
            else if (matchYear) score = 1;

            if (score > bestScore) {
                bestMatch = movie;
                bestScore = score;
                if (score === 3) break;
            }
        }

        return bestMatch;
    }

    // Validate that a bookmark URL actually points to pixeldrain.com
    function isPixeldrainUrl(url) {
        if (!url) return false;
        try {
            const parsedUrl = new URL(url);
            if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') return false;
            const host = parsedUrl.hostname.toLowerCase();
            return host === 'pixeldrain.com' || host.endsWith('.pixeldrain.com');
        } catch {
            return false;
        }
    }

    // Helper to format bytes
    function formatBytes(bytes, decimals = 2) {
        if (!+bytes || bytes < 0) return '0 Bytes';
        const k = 1024;
        const dm = decimals < 0 ? 0 : decimals;
        const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB', 'PB', 'EB', 'ZB', 'YB'];
        const i = Math.min(Math.floor(Math.log(bytes) / Math.log(k)), sizes.length - 1);
        return `${parseFloat((bytes / Math.pow(k, i)).toFixed(dm))} ${sizes[i]}`;
    }

    // Helper to format duration
    function formatDuration(minutes) {
        if (!+minutes || minutes < 0) return '0m';
        const h = Math.floor(minutes / 60);
        const m = minutes % 60;
        if (h > 0) {
            return `${h}h ${m}m`;
        }
        return `${m}m`;
    }

    // Helper to fetch pixeldrain file size and availability; returns { size, ok, isDead }
    async function fetchPixeldrainSize(url) {
        if (!isPixeldrainUrl(url)) return { size: 0, ok: true, isDead: false };
        let match = new URL(url).pathname.match(/^\/u\/([a-zA-Z0-9_-]+)/);
        if (match) {
            try {
                let res = await fetch(`https://pixeldrain.com/api/file/${match[1]}/info`);
                if (res.ok) {
                    let data = await res.json();
                    if (data && data.success === false && (data.value === 'file_not_found' || data.value === 'file_removed')) {
                        return { size: 0, ok: true, isDead: true };
                    }
                    return { size: data.size || 0, ok: true, isDead: false };
                }
                if (res.status === 404 || res.status === 410) {
                    return { size: 0, ok: true, isDead: true };
                }
                return { size: 0, ok: false, isDead: undefined };
            } catch (e) {
                console.error('Failed to fetch pixeldrain size', e);
                return { size: 0, ok: false, isDead: undefined };
            }
        }
        return { size: 0, ok: true, isDead: false };
    }

    // Scan all loaded Pixeldrain movie links for 404 / removed files
    async function checkAllLinks() {
        if (isCheckingLinks || allProcessedMovies.length === 0) return;

        const targets = allProcessedMovies.filter(m => isPixeldrainUrl(m.url) && /^\/u\/[a-zA-Z0-9_-]+/.test(new URL(m.url).pathname));
        if (targets.length === 0) {
            showScanStatus('No Pixeldrain /u/ file links found to check.');
            return;
        }

        const scanProcessId = currentProcessId;
        isCheckingLinks = true;
        checkLinksBtn.disabled = true;
        checkLinksLabel.textContent = `Checking 0/${targets.length}...`;

        let completed = 0;
        let deadCount = 0;
        let failedCount = 0;
        let nextIndex = 0;
        const updatesByUrl = new Map();
        const concurrency = 6;

        async function worker() {
            while (nextIndex < targets.length) {
                if (scanProcessId !== currentProcessId) return;
                const movie = targets[nextIndex++];
                const result = await fetchPixeldrainSize(movie.url);
                if (scanProcessId !== currentProcessId) return;

                completed++;
                checkLinksLabel.textContent = `Checking ${completed}/${targets.length}...`;

                if (result.ok) {
                    movie.isDead = result.isDead;
                    movie.fileSize = result.size;
                    if (result.isDead) deadCount++;
                    updatesByUrl.set(movie.url, { isDead: result.isDead, fileSize: result.size });
                } else {
                    failedCount++;
                }
            }
        }

        try {
            await Promise.all(Array.from({ length: Math.min(concurrency, targets.length) }, () => worker()));
        } finally {
            isCheckingLinks = false;
            checkLinksBtn.disabled = false;
            checkLinksLabel.textContent = 'Check 404s';
        }

        if (scanProcessId !== currentProcessId) return;

        // Persist results to both EN and JP caches so toggling JP Posters keeps 404 status
        if (updatesByUrl.size > 0) {
            chrome.storage.local.get(['movieCacheV6_en', 'movieCacheV6_jp'], (stored) => {
                const toSave = {};
                for (const key of ['movieCacheV6_en', 'movieCacheV6_jp']) {
                    const cache = stored[key];
                    if (!cache) continue;
                    let modified = false;
                    for (const id of Object.keys(cache)) {
                        const entry = cache[id];
                        const update = entry && updatesByUrl.get(entry.url);
                        if (update) {
                            entry.isDead = update.isDead;
                            entry.fileSize = update.fileSize;
                            modified = true;
                        }
                    }
                    if (modified) toSave[key] = cache;
                }
                if (Object.keys(toSave).length > 0) {
                    chrome.storage.local.set(toSave);
                }
            });
        }

        if (deadCount === 0 && deadFilterState !== 'all') {
            deadFilterState = 'all';
        }

        renderGenreFilters();
        applySortingAndRender();

        const failedNote = failedCount > 0 ? ` (${failedCount} could not be checked)` : '';
        if (deadCount > 0) {
            const msg = `Found ${deadCount} expired/deleted (404) ${deadCount === 1 ? 'movie' : 'movies'}${failedNote}. Click the 404 pill to view or hide them.`;
            showScanStatus(msg, 'has-dead');
            if (!settingsModal.classList.contains('hidden')) {
                showSettingsFeedback(msg, 'error');
            }
        } else {
            const msg = `Checked ${targets.length} ${targets.length === 1 ? 'link' : 'links'} — no 404s found${failedNote}.`;
            showScanStatus(msg, failedCount > 0 ? '' : 'all-ok');
            if (!settingsModal.classList.contains('hidden')) {
                showSettingsFeedback(msg, 'success');
            }
        }
    }

    // 5. Process Bookmarks and Fetch Posters
    async function processBookmarks(bookmarks, apiKey) {
        const processId = ++currentProcessId;
        const cacheKey = isJpPostersEnabled ? 'movieCacheV6_jp' : 'movieCacheV6_en';

        chrome.storage.local.get([cacheKey], async function (result) {
            if (processId !== currentProcessId) return; // Abort if a new process started

            let cache = result[cacheKey] || {};
            let cacheUpdated = false;

            // Filter for valid pixeldrain links
            let validBookmarks = bookmarks.filter(b => isPixeldrainUrl(b.url));

            if (validBookmarks.length === 0) {
                movieGrid.innerHTML = '';
                showStatusMessage(
                    'No Movie Links Found',
                    'Your bookmark folder was found, but it does not contain any <strong>pixeldrain.com</strong> links. Please add Pixeldrain movie bookmarks and refresh.'
                );
                allProcessedMovies = [];
                renderGenreFilters();
                return;
            }

            // Fetch genre map once if needed
            if (Object.keys(genreMap).length === 0) {
                try {
                    let genreRes = await fetch(`https://api.themoviedb.org/3/genre/movie/list?api_key=${encodeURIComponent(apiKey)}&language=en-US`);
                    if (genreRes.ok) {
                        let genreData = await genreRes.json();
                        if (genreData.genres) {
                            for (let g of genreData.genres) {
                                genreMap[g.id] = g.name;
                            }
                        }
                    }
                } catch (e) {
                    console.error('Failed to fetch genres', e);
                }
            }

            if (processId !== currentProcessId) return; // Abort if a new process started while fetching genres

            movieGrid.innerHTML = ''; // Clear loading state
            statusMessage.classList.add('hidden');

            // Add skeleton placeholders
            for (let i = 0; i < validBookmarks.length; i++) {
                const skeleton = document.createElement('div');
                skeleton.className = 'movie-card skeleton';
                movieGrid.appendChild(skeleton);
            }

            allProcessedMovies = [];

            for (let bookmark of validBookmarks) {
                if (processId !== currentProcessId) return; // Abort if a new process started

                let parsed = parseFilename(bookmark.title);

                // Check cache first
                let cachedData = cache[bookmark.id];
                let movieData = null;

                // Validate cached data completeness
                if (cachedData && cachedData.originalTitle === bookmark.title && cachedData.genres && cachedData.dateAdded !== undefined && cachedData.popularity !== undefined) {
                    movieData = cachedData;
                    const urlChanged = movieData.url !== bookmark.url;
                    movieData.url = bookmark.url; // Always ensure URL is fresh
                    movieData.dateAdded = bookmark.dateAdded || movieData.dateAdded || 0;

                    if (movieData.fileSize === undefined || urlChanged) {
                        const sizeRes = await fetchPixeldrainSize(bookmark.url);
                        if (sizeRes.ok) {
                            movieData.fileSize = sizeRes.size;
                            movieData.isDead = sizeRes.isDead;
                            cacheUpdated = true;
                        } else {
                            movieData.fileSize = undefined;
                            if (urlChanged) {
                                movieData.isDead = undefined;
                                cacheUpdated = true;
                            }
                        }
                    }
                    if (movieData.duration === undefined) {
                        // Backfill duration using cached tmdbId when available
                        try {
                            let targetId = movieData.tmdbId || null;
                            let searchSucceeded = Boolean(targetId);

                            if (!targetId) {
                                let query = encodeURIComponent(parsed.title);
                                let yearQuery = parsed.year ? `&year=${encodeURIComponent(parsed.year)}` : '';
                                let res = await fetch(`https://api.themoviedb.org/3/search/movie?api_key=${encodeURIComponent(apiKey)}&query=${query}${yearQuery}`);
                                if (res.ok) {
                                    searchSucceeded = true;
                                    let data = await res.json();
                                    if ((!data.results || data.results.length === 0) && parsed.year) {
                                        res = await fetch(`https://api.themoviedb.org/3/search/movie?api_key=${encodeURIComponent(apiKey)}&query=${query}`);
                                        if (res.ok) {
                                            data = await res.json();
                                        } else {
                                            searchSucceeded = false;
                                        }
                                    }
                                    if (searchSucceeded && data.results && data.results.length > 0) {
                                        const match = findBestTmdbMatch(data.results, parsed);
                                        targetId = match ? match.id : null;
                                    }
                                }
                            }

                            if (targetId) {
                                let detRes = await fetch(`https://api.themoviedb.org/3/movie/${targetId}?api_key=${encodeURIComponent(apiKey)}`);
                                if (detRes.ok) {
                                    let detData = await detRes.json();
                                    movieData.duration = detData.runtime || 0;
                                    movieData.tmdbId = targetId;
                                    movieData.imdbId = detData.imdb_id || null;
                                    cacheUpdated = true;
                                }
                            } else if (searchSucceeded) {
                                movieData.duration = 0;
                                cacheUpdated = true;
                            }
                        } catch (e) {
                            console.error('Failed to backfill duration for', parsed.title, e);
                        }
                    }
                } else {
                    // Fetch from API
                    let posterUrl = null;
                    let displayTitle = parsed.title;
                    let displayYear = parsed.year;
                    let fullReleaseDate = parsed.year ? `${parsed.year}-01-01` : null;
                    let displayGenres = [];
                    let displayPopularity = 0;
                    let displayRating = 0;
                    let displayDuration = 0;
                    let displayImdbId = undefined;
                    let bestMatch = null;
                    let tmdbFetchOk = false;
                    let detailsFetchOk = true;
                    let genresComplete = true;

                    try {
                        let query = encodeURIComponent(parsed.title);
                        let yearQuery = parsed.year ? `&year=${encodeURIComponent(parsed.year)}` : '';

                        // First attempt: search with year in default language for accurate title matching
                        let res = await fetch(`https://api.themoviedb.org/3/search/movie?api_key=${encodeURIComponent(apiKey)}&query=${query}${yearQuery}`);
                        let data = null;
                        if (res.ok) {
                            data = await res.json();
                            tmdbFetchOk = true;
                        }

                        // Fallback attempt: if no results, search without year
                        if (tmdbFetchOk && (!data || !data.results || data.results.length === 0) && parsed.year) {
                            res = await fetch(`https://api.themoviedb.org/3/search/movie?api_key=${encodeURIComponent(apiKey)}&query=${query}`);
                            if (res.ok) {
                                data = await res.json();
                            } else {
                                tmdbFetchOk = false;
                            }
                        }

                        if (tmdbFetchOk && data && data.results && data.results.length > 0) {
                            bestMatch = findBestTmdbMatch(data.results, parsed);

                            // Fetch details for runtime and localized posters
                            if (bestMatch.id) {
                                detailsFetchOk = false;
                                try {
                                    let langParam = isJpPostersEnabled ? '&language=ja-JP' : '';
                                    let detRes = await fetch(`https://api.themoviedb.org/3/movie/${bestMatch.id}?api_key=${encodeURIComponent(apiKey)}${langParam}`);
                                    if (detRes.ok) {
                                        let detData = await detRes.json();
                                        displayDuration = detData.runtime || 0;
                                        displayImdbId = detData.imdb_id || null;
                                        detailsFetchOk = true;

                                        if (isJpPostersEnabled) {
                                            if (detData.poster_path) {
                                                bestMatch.poster_path = detData.poster_path;
                                            }
                                            if (detData.title) {
                                                bestMatch.title = detData.title;
                                            }
                                        }
                                    }
                                } catch (e) {
                                    console.error('Failed to fetch details for', parsed.title, e);
                                }
                            }

                            if (bestMatch.poster_path) {
                                posterUrl = `https://image.tmdb.org/t/p/w500${bestMatch.poster_path}`;
                            }
                            displayTitle = bestMatch.title || displayTitle;
                            displayYear = bestMatch.release_date ? bestMatch.release_date.substring(0, 4) : displayYear;
                            fullReleaseDate = bestMatch.release_date || fullReleaseDate;

                            if (bestMatch.genres && Array.isArray(bestMatch.genres)) {
                                displayGenres = bestMatch.genres.map(g => g.name);
                            } else if (bestMatch.genre_ids && Array.isArray(bestMatch.genre_ids)) {
                                if (bestMatch.genre_ids.length > 0 && Object.keys(genreMap).length === 0) {
                                    genresComplete = false;
                                }
                                displayGenres = bestMatch.genre_ids.map(id => genreMap[id]).filter(Boolean);
                            }

                            // Custom language genres
                            let origLang = bestMatch.original_language;
                            if (origLang) {
                                const asianLangs = ['ja', 'ko', 'zh', 'cn', 'tw', 'th', 'vi', 'id', 'tl'];
                                if (asianLangs.includes(origLang)) {
                                    if (!displayGenres.includes('Asian')) displayGenres.push('Asian');
                                } else if (origLang !== 'en') {
                                    if (!displayGenres.includes('Foreign')) displayGenres.push('Foreign');
                                }
                            }
                            displayPopularity = bestMatch.popularity || 0;
                            displayRating = bestMatch.vote_average || 0;
                        }
                    } catch (e) {
                        console.error('Error fetching TMDB data for', parsed.title, e);
                        tmdbFetchOk = false;
                    }

                    const sizeRes = await fetchPixeldrainSize(bookmark.url);

                    movieData = {
                        originalTitle: bookmark.title,
                        posterUrl: posterUrl,
                        title: displayTitle,
                        year: displayYear,
                        fullReleaseDate: fullReleaseDate,
                        url: bookmark.url,
                        dateAdded: bookmark.dateAdded || 0,
                        genres: displayGenres,
                        popularity: displayPopularity,
                        rating: displayRating,
                        fileSize: sizeRes.ok ? sizeRes.size : undefined,
                        isDead: sizeRes.ok ? sizeRes.isDead : undefined,
                        duration: detailsFetchOk ? displayDuration : undefined,
                        tmdbId: bestMatch ? bestMatch.id : null,
                        imdbId: bestMatch ? (detailsFetchOk ? displayImdbId : undefined) : null
                    };

                    // Only persist to cache when TMDB search/details succeeded and genre names were available
                    if (tmdbFetchOk && detailsFetchOk && genresComplete) {
                        cache[bookmark.id] = movieData;
                        cacheUpdated = true;
                    }
                }

                if (processId !== currentProcessId) return; // Abort if a new process started
                allProcessedMovies.push(movieData);
            }

            if (processId !== currentProcessId) return; // Abort if a new process started

            if (cacheUpdated) {
                chrome.storage.local.set({ [cacheKey]: cache });
            }

            renderGenreFilters();
            applySortingAndRender();
        });
    }

    // Render genre filters
    function renderGenreFilters() {
        const genreContainer = document.getElementById('genre-filters');
        genreContainer.innerHTML = '';

        let genreCounts = {};
        let deadCount = 0;
        for (let m of allProcessedMovies) {
            if (m.isDead) deadCount++;
            if (m.genres) {
                m.genres.forEach(g => {
                    genreCounts[g] = (genreCounts[g] || 0) + 1;
                });
            }
        }

        if (deadCount === 0) {
            deadFilterState = 'all';
        }

        // Prune selected/excluded genres that no longer exist in the current library
        for (let g of [...activeGenres]) {
            if (!(g in genreCounts)) activeGenres.delete(g);
        }
        for (let g of [...excludedGenres]) {
            if (!(g in genreCounts)) excludedGenres.delete(g);
        }

        let sortedGenres = Object.keys(genreCounts).sort();
        let maxCount = Math.max(...Object.values(genreCounts), 1);

        // Render 'All' button safely without innerHTML XSS
        const allBtn = document.createElement('button');
        allBtn.className = 'genre-btn';
        allBtn.style.setProperty('--genre-weight', '1');
        // 'All' is active ONLY when no genre or 404 filter is set
        if (activeGenres.size === 0 && excludedGenres.size === 0 && deadFilterState === 'all') {
            allBtn.classList.add('active');
        }

        const allLabel = document.createElement('span');
        allLabel.textContent = 'All';
        const allCount = document.createElement('span');
        allCount.className = 'genre-count';
        allCount.textContent = allProcessedMovies.length;
        allBtn.appendChild(allLabel);
        allBtn.appendChild(allCount);

        allBtn.addEventListener('click', () => {
            activeGenres.clear();
            excludedGenres.clear();
            deadFilterState = 'all';
            renderGenreFilters();
            applySortingAndRender();
        });
        genreContainer.appendChild(allBtn);

        // Render 3-state 404 filter pill when any dead links are known
        if (deadCount > 0) {
            const deadBtn = document.createElement('button');
            deadBtn.className = 'genre-btn dead-filter';
            deadBtn.style.setProperty('--genre-weight', '0.75');
            deadBtn.title = 'Click once to show only 404s, again to hide 404s, again to reset';

            if (deadFilterState === 'only') deadBtn.classList.add('active');
            if (deadFilterState === 'exclude') deadBtn.classList.add('excluded');

            const deadLabel = document.createElement('span');
            deadLabel.textContent = '404';
            const deadCountSpan = document.createElement('span');
            deadCountSpan.className = 'genre-count';
            deadCountSpan.textContent = deadCount;
            deadBtn.appendChild(deadLabel);
            deadBtn.appendChild(deadCountSpan);

            deadBtn.addEventListener('click', () => {
                if (deadFilterState === 'all') deadFilterState = 'only';
                else if (deadFilterState === 'only') deadFilterState = 'exclude';
                else deadFilterState = 'all';
                renderGenreFilters();
                applySortingAndRender();
            });
            genreContainer.appendChild(deadBtn);
        }

        for (let g of sortedGenres) {
            const btn = document.createElement('button');
            btn.className = 'genre-btn';

            let weight = genreCounts[g] / maxCount;
            weight = Math.max(0.15, weight); // minimum weight so it doesn't disappear
            btn.style.setProperty('--genre-weight', weight);

            if (activeGenres.has(g)) btn.classList.add('active');
            if (excludedGenres.has(g)) btn.classList.add('excluded');

            const labelSpan = document.createElement('span');
            labelSpan.textContent = g;
            const countSpan = document.createElement('span');
            countSpan.className = 'genre-count';
            countSpan.textContent = genreCounts[g];
            btn.appendChild(labelSpan);
            btn.appendChild(countSpan);

            // 3-state cycle: default → active (include) → excluded (hide) → default
            btn.addEventListener('click', () => {
                if (excludedGenres.has(g)) {
                    excludedGenres.delete(g);
                } else if (activeGenres.has(g)) {
                    activeGenres.delete(g);
                    excludedGenres.add(g);
                } else {
                    activeGenres.add(g);
                }
                renderGenreFilters();
                applySortingAndRender();
            });
            genreContainer.appendChild(btn);
        }
    }

    // Sort listener
    sortSelect.addEventListener('change', () => {
        applySortingAndRender();
    });

    // Return numeric timestamp for a movie's release date, or null if unknown/missing
    function getReleaseTimestamp(movie) {
        const raw = movie.fullReleaseDate;
        if (!raw) return null;
        // Treat legacy missing-date sentinel ('1900-01-01' without a TMDB match) as unknown
        if (raw === '1900-01-01' && !movie.tmdbId) return null;
        const ts = new Date(raw).getTime();
        return isNaN(ts) ? null : ts;
    }

    function applySortingAndRender() {
        const sortMode = sortSelect.value;

        // Filter by 404 state and genre
        let moviesToRender = allProcessedMovies.filter(m => {
            if (deadFilterState === 'only' && !m.isDead) return false;
            if (deadFilterState === 'exclude' && m.isDead) return false;
            // Hide movies that contain any excluded genre
            if (excludedGenres.size > 0 && m.genres) {
                for (let exG of excludedGenres) {
                    if (m.genres.includes(exG)) return false;
                }
            }
            if (activeGenres.size === 0) return true;
            if (!m.genres) return false;
            // AND logic: movie must have ALL selected genres
            for (let activeG of activeGenres) {
                if (!m.genres.includes(activeG)) return false;
            }
            return true;
        });

        // Safe sort handling null/undefined values (unknown release dates always sort last)
        moviesToRender.sort((a, b) => {
            if (sortMode === 'title-asc') {
                return (a.title || '').localeCompare(b.title || '');
            } else if (sortMode === 'title-desc') {
                return (b.title || '').localeCompare(a.title || '');
            } else if (sortMode === 'date-desc' || sortMode === 'date-asc') {
                const tsA = getReleaseTimestamp(a);
                const tsB = getReleaseTimestamp(b);
                if (tsA === null && tsB === null) return 0;
                if (tsA === null) return 1;
                if (tsB === null) return -1;
                return sortMode === 'date-desc' ? tsB - tsA : tsA - tsB;
            } else if (sortMode === 'added-desc') {
                return (b.dateAdded || 0) - (a.dateAdded || 0);
            } else if (sortMode === 'added-asc') {
                return (a.dateAdded || 0) - (b.dateAdded || 0);
            } else if (sortMode === 'popularity-desc') {
                return (b.popularity || 0) - (a.popularity || 0);
            } else if (sortMode === 'rating-desc') {
                return (b.rating || 0) - (a.rating || 0);
            } else if (sortMode === 'size-desc') {
                return (b.fileSize || 0) - (a.fileSize || 0);
            } else if (sortMode === 'size-asc') {
                return (a.fileSize || 0) - (b.fileSize || 0);
            } else if (sortMode === 'duration-desc') {
                return (b.duration || 0) - (a.duration || 0);
            } else if (sortMode === 'duration-asc') {
                return (a.duration || 0) - (b.duration || 0);
            }
            return 0;
        });

        movieGrid.innerHTML = '';
        let currentDecade = null;

        for (let movie of moviesToRender) {
            if (sortMode.startsWith('date-')) {
                const ts = getReleaseTimestamp(movie);
                let decadeStr = 'Unknown';
                if (ts !== null && movie.fullReleaseDate) {
                    const yearMatch = movie.fullReleaseDate.match(/^(\d{4})/);
                    if (yearMatch) {
                        const year = parseInt(yearMatch[1], 10);
                        decadeStr = `${Math.floor(year / 10) * 10}s`;
                    }
                }

                if (decadeStr !== currentDecade) {
                    currentDecade = decadeStr;
                    const header = document.createElement('div');
                    header.className = 'decade-header';
                    header.textContent = currentDecade;
                    movieGrid.appendChild(header);
                }
            }

            renderMovieCard(movie);
        }
    }

    const ddlUrlFor = (query) => `https://ddlbase.com/search/${encodeURIComponent(query)}/`;

    // Persist a fetched IMDb ID into both EN and JP caches for matching TMDB ID
    function saveImdbIdToCaches(tmdbId, imdbId) {
        if (!tmdbId) return;
        chrome.storage.local.get(['movieCacheV6_en', 'movieCacheV6_jp'], (stored) => {
            const toSave = {};
            for (const key of ['movieCacheV6_en', 'movieCacheV6_jp']) {
                const cache = stored[key];
                if (!cache) continue;
                let modified = false;
                for (const id of Object.keys(cache)) {
                    const entry = cache[id];
                    if (entry && entry.tmdbId === tmdbId) {
                        entry.imdbId = imdbId;
                        modified = true;
                    }
                }
                if (modified) toSave[key] = cache;
            }
            if (Object.keys(toSave).length > 0) {
                chrome.storage.local.set(toSave);
            }
        });
    }

    function openExternalUrl(url) {
        if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.create) {
            chrome.tabs.create({ url });
        } else {
            window.open(url, '_blank', 'noopener,noreferrer');
        }
    }

    // Open DDL Base search using IMDb ID when available (fetching it lazily for older cache entries)
    async function openDdlSearch(movie, btn) {
        let query = movie.imdbId || '';

        if (!query && movie.imdbId === undefined && movie.tmdbId && currentApiKey) {
            btn.disabled = true;
            btn.textContent = '...';
            try {
                const res = await fetch(`https://api.themoviedb.org/3/movie/${movie.tmdbId}?api_key=${encodeURIComponent(currentApiKey)}`);
                if (res.ok) {
                    const detData = await res.json();
                    movie.imdbId = detData.imdb_id || null;
                    saveImdbIdToCaches(movie.tmdbId, movie.imdbId);
                    query = movie.imdbId || '';
                }
            } catch (e) {
                console.error('Failed to fetch IMDb ID for', movie.title, e);
            } finally {
                btn.disabled = false;
                btn.textContent = 'DDL';
            }
        }

        if (!query) {
            const fallbackSource = movie.originalTitle || movie.title || '';
            query = parseFilename(fallbackSource).title || movie.title || '';
        }

        if (query) {
            openExternalUrl(ddlUrlFor(query));
        }
    }

    // 6. Render Card with XSS safety, accessibility, and error handling
    function renderMovieCard(movie) {
        const { url, posterUrl, title, year, fileSize, duration, isDead = false } = movie;
        const card = document.createElement('div');
        card.className = isDead ? 'movie-card is-dead' : 'movie-card';
        card.setAttribute('tabindex', '0');
        card.setAttribute('role', 'button');
        card.setAttribute('aria-label', `${title || 'Movie'}${year ? ` (${year})` : ''}${isDead ? ' (404 Not Found)' : ''}`);

        // Open URL safely on click or keyboard Enter/Space
        const openMovieUrl = () => {
            try {
                const parsedUrl = new URL(url);
                if (parsedUrl.protocol === 'http:' || parsedUrl.protocol === 'https:') {
                    window.open(url, '_blank', 'noopener,noreferrer');
                } else {
                    console.warn('Blocked unsafe URL scheme:', url);
                }
            } catch (e) {
                console.error('Invalid URL:', url);
            }
        };

        card.addEventListener('click', openMovieUrl);
        card.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                openMovieUrl();
            }
        });

        // Function to create fallback title span safely (no innerHTML)
        const showTitleFallback = () => {
            const span = document.createElement('span');
            span.className = 'fallback-title';
            span.textContent = title || 'Untitled Movie';
            card.appendChild(span);
        };

        if (posterUrl) {
            const img = document.createElement('img');
            img.src = posterUrl;
            img.alt = title || 'Movie Poster';
            img.loading = 'lazy';
            img.onerror = () => {
                img.remove();
                showTitleFallback();
            };
            card.appendChild(img);
        } else {
            showTitleFallback();
        }

        if (fileSize !== undefined && fileSize > 0) {
            const sizeDiv = document.createElement('div');
            sizeDiv.className = 'filesize';
            sizeDiv.textContent = formatBytes(fileSize);
            card.appendChild(sizeDiv);
        }

        if (duration !== undefined && duration > 0) {
            const durDiv = document.createElement('div');
            durDiv.className = 'duration';
            durDiv.textContent = formatDuration(duration);
            card.appendChild(durDiv);
        }

        if (isDead) {
            const actionsDiv = document.createElement('div');
            actionsDiv.className = 'dead-actions';

            const deadDiv = document.createElement('div');
            deadDiv.className = 'dead-badge';
            deadDiv.title = 'File not found on Pixeldrain (404)';
            deadDiv.textContent = '404';
            actionsDiv.appendChild(deadDiv);

            const ddlBtn = document.createElement('button');
            ddlBtn.type = 'button';
            ddlBtn.className = 'ddl-badge';
            ddlBtn.textContent = 'DDL';
            ddlBtn.title = movie.imdbId
                ? `Search on DDL Base (${movie.imdbId})`
                : 'Search on DDL Base (uses IMDb ID if available)';
            ddlBtn.setAttribute('aria-label', `Search ${title || 'movie'} on DDL Base`);
            ddlBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                openDdlSearch(movie, ddlBtn);
            });
            ddlBtn.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    e.stopPropagation();
                    openDdlSearch(movie, ddlBtn);
                }
            });
            actionsDiv.appendChild(ddlBtn);

            card.appendChild(actionsDiv);
        }

        movieGrid.appendChild(card);
    }
});
