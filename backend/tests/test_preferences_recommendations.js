/**
 * Isolated Integration Test Suite for:
 * 1. One-Time Category Selection Popup Eligibility & Persistence
 * 2. Dynamic Category Selection (Active, Added, Renamed, Deactivated, Deleted)
 * 3. Personalized Poster Recommendations & Trending/Latest Fallback
 * 4. User Preferences & Profile -> Edit Interests
 *
 * Uses an isolated local test database (mongodb://127.0.0.1:27017/picposter_test_prefs)
 * and never reads or modifies production configuration or data.
 */

process.env.NODE_ENV = 'test';
process.env.PORT = '0';
process.env.MONGO_URI = 'mongodb://127.0.0.1:27017/picposter_test_prefs';
process.env.JWT_ACCESS_SECRET = 'isolated_test_access_secret_minimum_32_characters_long_123456';
process.env.JWT_REFRESH_SECRET = 'isolated_test_refresh_secret_minimum_32_characters_long_123456';
process.env.SMS_PROVIDER = 'MOCK';

const http = require('http');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const app = require('../src/app');
const User = require('../src/models/User');
const Category = require('../src/models/Category');
const Poster = require('../src/models/Poster');
const OtpVerification = require('../src/models/OtpVerification');

let server;
let baseUrl;

const request = (path, method = 'GET', body = null, token = null) => {
    return new Promise((resolve, reject) => {
        const url = new URL(`${baseUrl}${path}`);
        const headers = {};
        if (body !== null) {
            headers['Content-Type'] = 'application/json';
        }
        if (token) {
            headers['Authorization'] = `Bearer ${token}`;
        }

        const req = http.request(
            {
                hostname: url.hostname,
                port: url.port,
                path: url.pathname + url.search,
                method,
                headers,
            },
            (res) => {
                let data = '';
                res.on('data', (chunk) => {
                    data += chunk;
                });
                res.on('end', () => {
                    let parsed = data;
                    try {
                        parsed = JSON.parse(data);
                    } catch (_) {}
                    resolve({ status: res.statusCode, data: parsed });
                });
            }
        );

        req.on('error', reject);
        if (body !== null) {
            req.write(JSON.stringify(body));
        }
        req.end();
    });
};

const loginUserViaOtp = async (mobile, deviceId = 'flutter_device_1', platform = 'android') => {
    await request('/api/v1/auth/send-otp', 'POST', { mobile });
    const salt = await bcrypt.genSalt(10);
    const otpHash = await bcrypt.hash('123456', salt);
    await OtpVerification.findOneAndUpdate(
        { mobile },
        { otpHash, isUsed: false, expiresAt: new Date(Date.now() + 300000), attempts: 0 }
    );
    const res = await request('/api/v1/auth/verify-otp', 'POST', {
        mobile,
        otp: '123456',
        deviceId,
        platform,
    });
    return res;
};

const runTests = async () => {
    let passed = 0;
    let failed = 0;

    const assert = (condition, name, details = '') => {
        if (condition) {
            console.log(`✅ PASS: ${name}`);
            passed++;
        } else {
            console.error(`❌ FAIL: ${name}${details ? ` -> ${details}` : ''}`);
            failed++;
        }
    };

    try {
        await mongoose.connect(process.env.MONGO_URI);
        await mongoose.connection.dropDatabase();

        server = app.listen(0, '127.0.0.1');
        await new Promise((resolve) => server.once('listening', resolve));
        const addr = server.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;

        console.log('==================================================================');
        console.log('PicPoster Preferences & Personalized Recommendations Test Suite');
        console.log(`Isolated DB: ${process.env.MONGO_URI}`);
        console.log('==================================================================\n');

        // Seed test categories (6 active + 1 inactive)
        const catFestival = await Category.create({ name: 'Festival', slug: 'festival', sortOrder: 1, isActive: true, iconUrl: '/uploads/festival.webp' });
        const catBusiness = await Category.create({ name: 'Business', slug: 'business', sortOrder: 2, isActive: true, iconUrl: '/uploads/business.webp' });
        const catMotivational = await Category.create({ name: 'Motivational', slug: 'motivational', sortOrder: 3, isActive: true, iconUrl: '/uploads/motivational.webp' });
        const catDailyQuotes = await Category.create({ name: 'Daily Quotes', slug: 'daily-quotes', sortOrder: 4, isActive: true, iconUrl: '/uploads/quotes.webp' });
        const catGreetings = await Category.create({ name: 'Greetings', slug: 'greetings', sortOrder: 5, isActive: true, iconUrl: '/uploads/greetings.webp' });
        const catDevotional = await Category.create({ name: 'Devotional', slug: 'devotional', sortOrder: 6, isActive: true, iconUrl: '/uploads/devotional.webp' });
        const catInactive = await Category.create({ name: 'Archived', slug: 'archived', sortOrder: 7, isActive: false });

        // Seed posters across categories
        const baseTime = Date.now() - 1000000;
        const pBusiness1 = await Poster.create({
            title: 'Business Sale Offer',
            imageUrl: '/uploads/b1.webp',
            category: 'business',
            categoryId: catBusiness._id,
            language: 'English',
            isTrending: false,
            isActive: true,
            createdAt: new Date(baseTime + 1000),
        });
        const pMotivational1 = await Poster.create({
            title: 'Daily Hustle Quote',
            imageUrl: '/uploads/m1.webp',
            category: 'motivational',
            categoryId: catMotivational._id,
            language: 'English',
            isTrending: false,
            isActive: true,
            createdAt: new Date(baseTime + 2000),
        });
        const pFestival1 = await Poster.create({
            title: 'Diwali Wishes',
            imageUrl: '/uploads/f1.webp',
            category: 'festival',
            categoryId: catFestival._id,
            language: 'Hindi',
            isTrending: true,
            isActive: true,
            createdAt: new Date(baseTime + 3000),
        });
        const pGreetings1 = await Poster.create({
            title: 'Good Morning Greetings',
            imageUrl: '/uploads/g1.webp',
            category: 'greetings',
            categoryId: catGreetings._id,
            language: 'English',
            isTrending: false,
            isActive: true,
            createdAt: new Date(baseTime + 4000),
        });
        const pDevotional1 = await Poster.create({
            title: 'Morning Prayer',
            imageUrl: '/uploads/d1.webp',
            category: 'devotional',
            categoryId: catDevotional._id,
            language: 'Hindi',
            isTrending: true,
            isActive: true,
            createdAt: new Date(baseTime + 5000),
        });
        const pQuotes1 = await Poster.create({
            title: 'Wisdom Quote',
            imageUrl: '/uploads/q1.webp',
            category: 'daily-quotes',
            categoryId: catDailyQuotes._id,
            language: 'English',
            isTrending: false,
            isActive: true,
            createdAt: new Date(baseTime + 6000),
        });
        const pInactivePoster = await Poster.create({
            title: 'Hidden Inactive Business Poster',
            imageUrl: '/uploads/hidden.webp',
            category: 'business',
            categoryId: catBusiness._id,
            language: 'English',
            isTrending: true,
            isActive: false,
            createdAt: new Date(baseTime + 7000),
        });

        // 1. Auth guard checks
        const unauthPrefs = await request('/api/v1/user/preferences', 'GET');
        assert(unauthPrefs.status === 401, '1. Unauthenticated GET /user/preferences rejected with 401');

        const unauthSave = await request('/api/v1/user/preferences', 'PUT', { categoryIds: [catBusiness._id] });
        assert(unauthSave.status === 401, '2. Unauthenticated PUT /user/preferences rejected with 401');

        const unauthSkip = await request('/api/v1/user/preferences/skip', 'POST');
        assert(unauthSkip.status === 401, '3. Unauthenticated POST /user/preferences/skip rejected with 401');

        // 2. Scenario 1: Legacy already logged-in user (fields missing in MongoDB doc)
        const legacyInsert = await User.collection.insertOne({
            mobile: '+919900000001',
            name: 'Legacy User',
            role: 'user',
            isVerified: true,
            isActive: true,
            createdAt: new Date(),
            updatedAt: new Date(),
        });
        const legacyLogin = await loginUserViaOtp('+919900000001', 'legacy_dev_1');
        const legacyToken = legacyLogin.data.data.tokens.accessToken;

        const legacyPrefs = await request('/api/v1/user/preferences', 'GET', null, legacyToken);
        assert(
            legacyPrefs.status === 200 &&
                legacyPrefs.data.data.shouldShowPopup === true &&
                legacyPrefs.data.data.interestPopupShown === false,
            '4. Legacy user without popup fields receives shouldShowPopup=true on app load',
            JSON.stringify(legacyPrefs.data)
        );

        const legacyProfile = await request('/api/v1/user/profile', 'GET', null, legacyToken);
        assert(
            legacyProfile.status === 200 && legacyProfile.data.data.shouldShowInterestPopup === true,
            '5. GET /user/profile exposes shouldShowInterestPopup=true for legacy user'
        );

        // 3. Scenario 2: Newly registered user via OTP
        const userALogin = await loginUserViaOtp('+919900000002', 'userA_dev1');
        assert(userALogin.data.data.isNewUser === true, '6. New user registered via existing OTP flow');
        const userAToken = userALogin.data.data.tokens.accessToken;

        const userAPrefsInit = await request('/api/v1/user/preferences', 'GET', null, userAToken);
        assert(
            userAPrefsInit.status === 200 && userAPrefsInit.data.data.shouldShowPopup === true,
            '7. Newly registered user receives popup eligibility immediately after login'
        );

        // 4. Scenario 3: Existing logged-out user after next login
        await User.create({
            mobile: '+919900000003',
            name: 'Logged Out User',
            role: 'user',
            isVerified: true,
            isActive: true,
        });
        const userBLogin = await loginUserViaOtp('+919900000003', 'userB_dev1');
        assert(userBLogin.data.data.isNewUser === false, '8. Existing logged-out user authenticated via OTP');
        const userBToken = userBLogin.data.data.tokens.accessToken;

        const userBPrefsInit = await request('/api/v1/user/preferences', 'GET', null, userBToken);
        assert(
            userBPrefsInit.status === 200 && userBPrefsInit.data.data.shouldShowPopup === true,
            '9. Existing logged-out user receives popup after next login'
        );

        // 5. Admin exclusion
        const adminLoginRes = await request('/api/v1/auth/admin-login', 'POST', {
            username: 'admin',
            password: 'admin@123',
        });
        const adminToken = adminLoginRes.data.data.tokens.accessToken;
        const adminPrefs = await request('/api/v1/user/preferences', 'GET', null, adminToken);
        assert(
            adminPrefs.status === 200 && adminPrefs.data.data.shouldShowPopup === false,
            '10. Admin user never triggers category selection popup'
        );

        // 6. Dynamic category fetching (active only, excludes inactive & All Categories)
        const catRes = await request('/api/v1/posters/categories', 'GET');
        const catNames = catRes.data.data.map((c) => c.name);
        assert(
            catRes.status === 200 &&
                catNames.length === 6 &&
                !catNames.includes('Archived') &&
                !catNames.includes('All Categories'),
            '11. Dynamic category API returns only active DB categories without hardcoded All Categories',
            JSON.stringify(catNames)
        );

        // 7. Validation checks on Save Preferences
        const badIdRes = await request('/api/v1/user/preferences', 'PUT', { categoryIds: ['not-an-id'] }, userAToken);
        assert(badIdRes.status === 400, '12. Rejects malformed category ID');

        const inactiveSaveRes = await request('/api/v1/user/preferences', 'PUT', { categoryIds: [catInactive._id] }, userAToken);
        assert(inactiveSaveRes.status === 400, '13. Rejects inactive category ID');

        const emptyOnboardingRes = await request('/api/v1/user/preferences', 'PUT', { categoryIds: [] }, userAToken);
        assert(emptyOnboardingRes.status === 400, '14. Rejects empty selection during initial onboarding popup');

        // 8. Save Preferences (User A: Business + Motivational, User B: Festival + Greetings + Devotional)
        const saveUserA = await request(
            '/api/v1/user/preferences',
            'PUT',
            { categoryIds: [catBusiness._id, catMotivational._id], userId: legacyInsert.insertedId },
            userAToken
        );
        assert(
            saveUserA.status === 200 &&
                saveUserA.data.data.selectedCount === 2 &&
                saveUserA.data.data.interestPopupShown === true &&
                saveUserA.data.data.interestPopupSkipped === false &&
                saveUserA.data.data.shouldShowPopup === false,
            '15. User A saves multiple categories; popup marked shown; ignores tampered userId in body'
        );

        // Confirm legacy user was NOT modified by User A's request
        const legacyAfterTamper = await request('/api/v1/user/preferences', 'GET', null, legacyToken);
        assert(
            legacyAfterTamper.data.data.selectedCount === 0 && legacyAfterTamper.data.data.shouldShowPopup === true,
            '16. User A cannot modify another user preferences'
        );

        const saveUserB = await request(
            '/api/v1/user/preferences',
            'PUT',
            { categoryIds: [catFestival._id, catGreetings._id, catDevotional._id] },
            userBToken
        );
        assert(saveUserB.status === 200 && saveUserB.data.data.selectedCount === 3, '17. User B saves 3 categories');

        // 9. Logout, login again, and login on another device -> popup stays false, preferences preserved
        await request('/api/v1/auth/logout', 'POST', { refreshToken: userALogin.data.data.tokens.refreshToken }, userAToken);
        const userARelogin = await loginUserViaOtp('+919900000002', 'userA_device_2', 'ios');
        const userAToken2 = userARelogin.data.data.tokens.accessToken;
        const userAPrefsDevice2 = await request('/api/v1/user/preferences', 'GET', null, userAToken2);
        assert(
            userAPrefsDevice2.data.data.shouldShowPopup === false &&
                userAPrefsDevice2.data.data.selectedCount === 2,
            '18. Across logout/login and second device, popup is not shown again and preferences persist'
        );

        // 10. Skip popup + concurrent skip + stale skip protection
        const userCLogin = await loginUserViaOtp('+919900000004', 'userC_dev1');
        const userCToken = userCLogin.data.data.tokens.accessToken;
        const [skip1, skip2] = await Promise.all([
            request('/api/v1/user/preferences/skip', 'POST', {}, userCToken),
            request('/api/v1/user/preferences/skip', 'POST', {}, userCToken),
        ]);
        assert(
            skip1.status === 200 &&
                skip2.status === 200 &&
                skip1.data.data.interestPopupShown === true &&
                skip1.data.data.interestPopupSkipped === true &&
                skip1.data.data.shouldShowPopup === false,
            '19. Concurrent skip requests are idempotent and mark popup skipped permanently'
        );

        // Stale skip on User A must NOT overwrite User A's saved preferences
        const staleSkipA = await request('/api/v1/user/preferences/skip', 'POST', {}, userAToken2);
        assert(
            staleSkipA.status === 200 &&
                staleSkipA.data.data.interestPopupSkipped === false &&
                staleSkipA.data.data.selectedCount === 2,
            '20. Stale skip call cannot overwrite already saved user preferences'
        );

        // 11. Personalized Recommendations per user + zero duplicates + visibility rules
        const recA = await request('/api/v1/posters/recommended?page=1&limit=10', 'GET', null, userAToken2);
        const recAItems = recA.data.data;
        const recAIds = recAItems.map((p) => p._id.toString());
        const uniqueAIds = new Set(recAIds);
        assert(
            recA.status === 200 &&
                recA.data.personalization.mode === 'personalized' &&
                recAItems.length === 6 &&
                uniqueAIds.size === 6 &&
                !recAIds.includes(pInactivePoster._id.toString()) &&
                ['business', 'motivational'].includes(recAItems[0].category) &&
                ['business', 'motivational'].includes(recAItems[1].category) &&
                recAItems[0].isRecommended === true &&
                recAItems[1].isRecommended === true &&
                recAItems[2].isRecommended === false,
            '21. User A gets Business & Motivational prioritized first without duplicates or inactive posters',
            JSON.stringify(recAItems.map((p) => ({ title: p.title, cat: p.category, rec: p.isRecommended })))
        );

        const recB = await request('/api/v1/posters/recommended?page=1&limit=10', 'GET', null, userBToken);
        const recBItems = recB.data.data;
        assert(
            recB.status === 200 &&
                ['festival', 'greetings', 'devotional'].includes(recBItems[0].category) &&
                ['festival', 'greetings', 'devotional'].includes(recBItems[1].category) &&
                ['festival', 'greetings', 'devotional'].includes(recBItems[2].category) &&
                recBItems[0].isRecommended === true &&
                recBItems[3].isRecommended === false,
            '22. User B gets Festival, Greetings & Devotional prioritized first',
            JSON.stringify(recBItems.map((p) => ({ title: p.title, cat: p.category, rec: p.isRecommended })))
        );

        // Skipped User C gets Trending and Latest posters
        const recC = await request('/api/v1/posters/recommended?page=1&limit=10', 'GET', null, userCToken);
        const recCItems = recC.data.data;
        assert(
            recC.status === 200 &&
                recC.data.personalization.mode === 'skipped_trending_latest' &&
                recCItems[0].isTrending === true &&
                recCItems[1].isTrending === true,
            '23. Skipped user receives Trending & Latest posters fallback',
            JSON.stringify(recCItems.map((p) => ({ title: p.title, trending: p.isTrending })))
        );

        // Pagination & Filtering preserved
        const recAPage1 = await request('/api/v1/posters/recommended?page=1&limit=2', 'GET', null, userAToken2);
        const recAPage2 = await request('/api/v1/posters/recommended?page=2&limit=2', 'GET', null, userAToken2);
        const p1Ids = recAPage1.data.data.map((p) => p._id);
        const p2Ids = recAPage2.data.data.map((p) => p._id);
        const overlap = p1Ids.filter((id) => p2Ids.includes(id));
        assert(
            recAPage1.data.totalCount === 6 &&
                recAPage1.data.totalPages === 3 &&
                p1Ids.length === 2 &&
                p2Ids.length === 2 &&
                overlap.length === 0,
            '24. Pagination preserves totalCount, totalPages, and zero duplicate posters across pages'
        );

        const recAFiltered = await request('/api/v1/posters/recommended?language=Hindi', 'GET', null, userAToken2);
        assert(
            recAFiltered.status === 200 &&
                recAFiltered.data.data.every((p) => p.language === 'Hindi'),
            '25. Language filtering preserved on /posters/recommended'
        );

        // 12. Admin adds a new category & uploads a new poster -> dynamically reflected
        const newCatRes = await request(
            '/api/v1/admin/categories',
            'POST',
            { name: 'Sports', sortOrder: 8, isActive: true },
            adminToken
        );
        const catSportsId = newCatRes.data.data._id;
        const catsAfterAdd = await request('/api/v1/posters/categories', 'GET');
        assert(
            catsAfterAdd.data.data.some((c) => c.name === 'Sports'),
            '26. Newly created Admin category automatically appears in active categories API'
        );

        // Admin uploads new Business poster -> appears first for User A immediately
        const newBizPosterRes = await request(
            '/api/v1/admin/posters',
            'POST',
            {
                title: 'New Business Launch 2026',
                category: catBusiness._id,
                imageUrl: '/uploads/new_biz.webp',
                language: 'English',
                isActive: true,
            },
            adminToken
        );
        assert(newBizPosterRes.status === 201, '27. Admin created new Business poster');

        const recAAfterNewPoster = await request('/api/v1/posters/recommended?page=1&limit=10', 'GET', null, userAToken2);
        assert(
            recAAfterNewPoster.data.data[0].title === 'New Business Launch 2026',
            '28. Newly uploaded relevant poster immediately ranks #1 for User A'
        );

        // 13. Select All (All Categories control)
        const selectAllRes = await request('/api/v1/user/preferences', 'PUT', { selectAll: true }, legacyToken);
        assert(
            selectAllRes.status === 200 &&
                selectAllRes.data.data.allCategoriesSelected === true &&
                selectAllRes.data.data.selectedCount === 7,
            '29. Select All dynamically selects all 7 current active categories (including Sports)'
        );

        // 14. Profile -> Edit Interests (change to Sports only -> fallback when 0 posters -> then upload Sports poster)
        const editUserA = await request(
            '/api/v1/user/preferences',
            'PUT',
            { categoryIds: [catSportsId], mode: 'edit' },
            userAToken2
        );
        assert(
            editUserA.status === 200 &&
                editUserA.data.data.selectedCount === 1 &&
                editUserA.data.data.shouldShowPopup === false,
            '30. Edit Interests updates preferences without reactivating one-time popup'
        );

        const recAEmptyMatch = await request('/api/v1/posters/recommended', 'GET', null, userAToken2);
        assert(
            recAEmptyMatch.status === 200 &&
                recAEmptyMatch.data.personalization.mode === 'fallback_trending_latest' &&
                recAEmptyMatch.data.data.length === 7,
            '31. Graceful fallback to Trending/Latest feed when selected category has 0 posters'
        );

        // Upload a Sports poster -> User A immediately sees it prioritized!
        await request(
            '/api/v1/admin/posters',
            'POST',
            {
                title: 'Cricket Tournament Banner',
                category: catSportsId,
                imageUrl: '/uploads/sports1.webp',
                isActive: true,
            },
            adminToken
        );
        const recAAfterSports = await request('/api/v1/posters/recommended', 'GET', null, userAToken2);
        assert(
            recAAfterSports.data.personalization.mode === 'personalized' &&
                recAAfterSports.data.data[0].title === 'Cricket Tournament Banner',
            '32. Recommendations immediately reflect newly added poster in edited interest category'
        );

        // Clear preferences in Edit Interests mode
        const clearUserA = await request(
            '/api/v1/user/preferences',
            'PUT',
            { categoryIds: [], mode: 'edit' },
            userAToken2
        );
        assert(
            clearUserA.status === 200 &&
                clearUserA.data.data.selectedCount === 0 &&
                clearUserA.data.data.shouldShowPopup === false,
            '33. Edit Interests supports clearing preferences without re-triggering one-time popup'
        );

        // Renamed & deactivated category handling
        await request('/api/v1/admin/categories/' + catSportsId, 'PUT', { name: 'Athletics' }, adminToken);
        await request('/api/v1/admin/categories/' + catDevotional._id + '/status', 'PATCH', { isActive: false }, adminToken);

        const userBPrefsAfterAdminChanges = await request('/api/v1/user/preferences', 'GET', null, userBToken);
        const userBPrefNames = userBPrefsAfterAdminChanges.data.data.preferredCategories.map((c) => c.name);
        assert(
            !userBPrefNames.includes('Devotional') && userBPrefsAfterAdminChanges.data.data.selectedCount === 2,
            '34. Deactivated category is automatically excluded from resolved preferences',
            JSON.stringify(userBPrefNames)
        );

        const legacyPrefsAfterRename = await request('/api/v1/user/preferences', 'GET', null, legacyToken);
        const legacyPrefNames = legacyPrefsAfterRename.data.data.preferredCategories.map((c) => c.name);
        assert(
            legacyPrefNames.includes('Athletics') && !legacyPrefNames.includes('Sports'),
            '35. Renamed category automatically reflects new name in user preferences',
            JSON.stringify(legacyPrefNames)
        );

        console.log('\n==================================================================');
        console.log(`Test Results: ${passed} passed, ${failed} failed`);
        console.log('==================================================================');

        await mongoose.connection.dropDatabase();
        if (failed > 0) process.exitCode = 1;
    } catch (err) {
        console.error('❌ Test suite crashed:', err);
        process.exitCode = 1;
    } finally {
        if (server) {
            await new Promise((resolve) => server.close(resolve));
        }
        await mongoose.disconnect();
    }
};

runTests();
