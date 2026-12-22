const mongoose = require('mongoose');
const User = require('../models/User');
const Category = require('../models/Category');
const Poster = require('../models/Poster');
const AppError = require('../utils/appError');
const { escapeRegex, isValidObjectId } = require('../utils/sanitizer');

class PreferenceService {
    /**
     * Format a Category document into standard public category shape.
     * @param {Object} cat
     * @returns {Object}
     */
    _formatCategory(cat) {
        return {
            id: cat._id,
            _id: cat._id,
            name: cat.name,
            slug: cat.slug,
            iconUrl: cat.iconUrl || '',
            icon: cat.iconUrl || '',
            sortOrder: cat.sortOrder || 0,
        };
    }

    /**
     * Resolve active Category documents matching an array of Category ObjectIds.
     * Automatically filters out deleted or deactivated categories and reflects renames.
     * @param {Array} categoryIds
     * @returns {Promise<Array>}
     */
    async resolveActiveCategoriesByIds(categoryIds = []) {
        if (!Array.isArray(categoryIds) || categoryIds.length === 0) {
            return [];
        }

        const validIds = categoryIds
            .map((id) => (id && id._id ? id._id.toString() : id ? id.toString() : ''))
            .filter((id) => isValidObjectId(id));

        if (validIds.length === 0) {
            return [];
        }

        const activeCategories = await Category.find({
            _id: { $in: validIds },
            isActive: true,
        }).sort({ sortOrder: 1, name: 1 });

        return activeCategories;
    }

    /**
     * Fetch user's preference state and one-time popup eligibility.
     * Backward-compatible with existing users missing preference fields.
     * @param {string|mongoose.Types.ObjectId} userId
     * @returns {Promise<Object>}
     */
    async getUserPreferences(userId) {
        const user = await User.findById(userId);
        if (!user) {
            throw new AppError('User not found', 404, 'USER_NOT_FOUND');
        }

        const [allActiveCategories, activePreferred] = await Promise.all([
            Category.find({ isActive: true }).sort({ sortOrder: 1, name: 1 }),
            this.resolveActiveCategoriesByIds(user.preferredCategories || []),
        ]);

        const interestPopupShown = Boolean(user.interestPopupShown);
        const interestPopupSkipped = Boolean(user.interestPopupSkipped);
        const shouldShowPopup = user.role !== 'admin' && !interestPopupShown;

        const formattedPreferred = activePreferred.map((cat) => this._formatCategory(cat));
        const preferredCategoryIds = formattedPreferred.map((cat) => cat._id.toString());

        return {
            preferredCategories: formattedPreferred,
            preferredCategoryIds,
            selectedCount: formattedPreferred.length,
            availableCategoriesCount: allActiveCategories.length,
            allCategoriesSelected:
                allActiveCategories.length > 0 && formattedPreferred.length === allActiveCategories.length,
            interestPopupShown,
            interestPopupSkipped,
            shouldShowPopup,
            preferencesUpdatedAt: user.preferencesUpdatedAt || null,
        };
    }

    /**
     * Validate and atomically save/update user category preferences.
     * Marks the one-time popup as completed and never reactivates it.
     * @param {string|mongoose.Types.ObjectId} userId
     * @param {Object} payload
     * @returns {Promise<Object>}
     */
    async saveUserPreferences(userId, payload = {}) {
        const user = await User.findById(userId);
        if (!user) {
            throw new AppError('User not found', 404, 'USER_NOT_FOUND');
        }

        const {
            categoryIds,
            preferredCategories,
            selectAll = false,
            mode,
        } = payload;

        const isEditMode = mode === 'edit' || Boolean(user.interestPopupShown);
        let validatedObjectIds = [];

        if (selectAll === true || selectAll === 'true') {
            const allActiveCategories = await Category.find({ isActive: true }).sort({ sortOrder: 1, name: 1 });
            if (allActiveCategories.length === 0) {
                throw new AppError('No active categories are currently available', 400, 'NO_ACTIVE_CATEGORIES');
            }
            validatedObjectIds = allActiveCategories.map((cat) => cat._id);
        } else {
            const rawIds = categoryIds !== undefined ? categoryIds : preferredCategories;

            if (!Array.isArray(rawIds)) {
                throw new AppError('categoryIds must be an array of Category IDs', 400, 'VALIDATION_ERROR');
            }

            const trimmedIds = rawIds.map((id) => (id === null || id === undefined ? '' : String(id).trim()));
            const invalidId = trimmedIds.find((id) => !isValidObjectId(id));
            if (invalidId !== undefined) {
                throw new AppError(`Invalid category ID: "${invalidId}"`, 400, 'INVALID_CATEGORY_ID');
            }

            // Deduplicate while preserving selection order
            const uniqueIds = [...new Set(trimmedIds)];

            if (uniqueIds.length === 0 && !isEditMode) {
                throw new AppError('Please select at least one category or skip.', 400, 'VALIDATION_ERROR');
            }

            if (uniqueIds.length > 0) {
                const activeCategories = await Category.find({
                    _id: { $in: uniqueIds },
                    isActive: true,
                });

                if (activeCategories.length !== uniqueIds.length) {
                    throw new AppError(
                        'One or more selected categories do not exist or are inactive.',
                        400,
                        'INVALID_CATEGORY_ID'
                    );
                }

                const activeMap = new Map(activeCategories.map((cat) => [cat._id.toString(), cat._id]));
                validatedObjectIds = uniqueIds.map((id) => activeMap.get(id));
            }
        }

        await User.findOneAndUpdate(
            { _id: userId },
            {
                $set: {
                    preferredCategories: validatedObjectIds,
                    interestPopupShown: true,
                    interestPopupSkipped: false,
                    preferencesUpdatedAt: new Date(),
                },
            },
            { returnDocument: 'after' }
        );

        return this.getUserPreferences(userId);
    }

    /**
     * Atomically record that the user skipped the one-time category popup.
     * Safe against concurrent/duplicate skip calls and never overwrites saved preferences.
     * @param {string|mongoose.Types.ObjectId} userId
     * @returns {Promise<Object>}
     */
    async skipInterestPopup(userId) {
        const user = await User.findById(userId);
        if (!user) {
            throw new AppError('User not found', 404, 'USER_NOT_FOUND');
        }

        // Only set skipped flags if the popup has not already been completed
        await User.findOneAndUpdate(
            {
                _id: userId,
                interestPopupShown: { $ne: true },
            },
            {
                $set: {
                    interestPopupShown: true,
                    interestPopupSkipped: true,
                    preferencesUpdatedAt: new Date(),
                },
            },
            { returnDocument: 'after' }
        );

        return this.getUserPreferences(userId);
    }

    /**
     * Fetch personalized poster recommendations for a user, preserving pagination,
     * filtering, visibility rules, and deduplication, with fallback to Trending & Latest.
     * @param {Object|null} user
     * @param {Object} queryParams
     * @returns {Promise<Object>}
     */
    async getRecommendedPosters(user, queryParams = {}) {
        const { category, language, search, aspectRatio, isTrending, isPremium } = queryParams;

        const page = Math.max(1, parseInt(queryParams.page, 10) || 1);
        const limit = Math.max(1, Math.min(100, parseInt(queryParams.limit, 10) || 20));
        const skip = (page - 1) * limit;

        const baseFilter = { isActive: true };

        if (category && typeof category === 'string' && category.toLowerCase() !== 'all') {
            if (isValidObjectId(category.trim())) {
                baseFilter.$or = [
                    { categoryId: new mongoose.Types.ObjectId(category.trim()) },
                    { category: new RegExp(`^${escapeRegex(category.trim())}$`, 'i') },
                ];
            } else {
                baseFilter.category = new RegExp(`^${escapeRegex(category.trim())}$`, 'i');
            }
        }

        if (
            language &&
            typeof language === 'string' &&
            language.trim().toLowerCase() !== 'all' &&
            language.trim().toLowerCase() !== 'all languages'
        ) {
            baseFilter.language = new RegExp(`^${escapeRegex(language.trim())}$`, 'i');
        }

        if (aspectRatio && typeof aspectRatio === 'string' && aspectRatio.toLowerCase() !== 'all') {
            baseFilter.aspectRatio = aspectRatio;
        }

        if (isTrending !== undefined && isTrending !== '') {
            baseFilter.isTrending = isTrending === 'true' || isTrending === true;
        }

        if (isPremium !== undefined && isPremium !== '') {
            baseFilter.isPremium = isPremium === 'true' || isPremium === true;
        }

        if (search && typeof search === 'string' && search.trim()) {
            const searchRegex = new RegExp(escapeRegex(search.trim()), 'i');
            const searchCond = [
                { title: searchRegex },
                { tags: searchRegex },
                { category: searchRegex },
            ];
            if (baseFilter.$or) {
                baseFilter.$and = [{ $or: baseFilter.$or }, { $or: searchCond }];
                delete baseFilter.$or;
            } else {
                baseFilter.$or = searchCond;
            }
        }

        // Resolve user's active preferred categories
        let activePreferredCategories = [];
        if (user && user.role !== 'admin' && Array.isArray(user.preferredCategories) && user.preferredCategories.length > 0) {
            activePreferredCategories = await this.resolveActiveCategoriesByIds(user.preferredCategories);
        }

        const hasActivePreferences = activePreferredCategories.length > 0;
        const preferredObjectIds = activePreferredCategories.map((cat) => cat._id);
        const preferredSlugAndNameLowers = [
            ...new Set(
                activePreferredCategories.flatMap((cat) => [
                    cat.slug.toLowerCase(),
                    cat.name.toLowerCase(),
                ])
            ),
        ];

        let preferredMongoCondition = null;
        if (hasActivePreferences) {
            const slugRegexes = preferredSlugAndNameLowers.map(
                (val) => new RegExp(`^${escapeRegex(val)}$`, 'i')
            );
            preferredMongoCondition = {
                $or: [
                    { categoryId: { $in: preferredObjectIds } },
                    { category: { $in: slugRegexes } },
                ],
            };
        }

        const countMatchedFilter = preferredMongoCondition
            ? baseFilter.$and
                ? { ...baseFilter, $and: [...baseFilter.$and, preferredMongoCondition] }
                : baseFilter.$or
                ? { ...baseFilter, $and: [{ $or: baseFilter.$or }, preferredMongoCondition] }
                : { ...baseFilter, ...preferredMongoCondition }
            : null;

        if (countMatchedFilter && baseFilter.$or && countMatchedFilter.$and) {
            delete countMatchedFilter.$or;
        }

        const [totalCount, matchedCount] = await Promise.all([
            Poster.countDocuments(baseFilter),
            countMatchedFilter ? Poster.countDocuments(countMatchedFilter) : Promise.resolve(0),
        ]);

        const totalPages = Math.ceil(totalCount / limit) || 1;
        const usePersonalizedOrder = hasActivePreferences && matchedCount > 0;

        let personalizationMode = 'trending_latest_default';
        if (user && user.interestPopupSkipped && !hasActivePreferences) {
            personalizationMode = 'skipped_trending_latest';
        } else if (hasActivePreferences && matchedCount > 0) {
            personalizationMode = 'personalized';
        } else if (hasActivePreferences && matchedCount === 0) {
            personalizationMode = 'fallback_trending_latest';
        }

        const pipeline = [{ $match: baseFilter }];

        if (usePersonalizedOrder) {
            pipeline.push({
                $addFields: {
                    isPreferredMatch: {
                        $cond: [
                            {
                                $or: [
                                    { $in: ['$categoryId', preferredObjectIds] },
                                    {
                                        $in: [
                                            { $toLower: { $ifNull: ['$category', ''] } },
                                            preferredSlugAndNameLowers,
                                        ],
                                    },
                                ],
                            },
                            1,
                            0,
                        ],
                    },
                    engagementScore: {
                        $add: [
                            { $multiply: [{ $ifNull: ['$downloadsCount', 0] }, 5] },
                            { $multiply: [{ $ifNull: ['$sharesCount', 0] }, 10] },
                            { $ifNull: ['$viewsCount', 0] },
                        ],
                    },
                },
            });

            pipeline.push({
                $sort: {
                    isPreferredMatch: -1,
                    createdAt: -1,
                    isTrending: -1,
                    engagementScore: -1,
                    _id: 1,
                },
            });
        } else {
            pipeline.push({
                $addFields: {
                    isPreferredMatch: 0,
                    engagementScore: {
                        $add: [
                            { $multiply: [{ $ifNull: ['$downloadsCount', 0] }, 5] },
                            { $multiply: [{ $ifNull: ['$sharesCount', 0] }, 10] },
                            { $ifNull: ['$viewsCount', 0] },
                        ],
                    },
                },
            });

            // Fallback: Trending posters first, then Latest & relevant posters
            pipeline.push({
                $sort: {
                    isTrending: -1,
                    createdAt: -1,
                    engagementScore: -1,
                    _id: 1,
                },
            });
        }

        pipeline.push({ $skip: skip }, { $limit: limit });

        const posters = await Poster.aggregate(pipeline);

        const formattedPosters = posters.map((p) => ({
            id: p._id,
            _id: p._id,
            title: p.title,
            imageUrl: p.imageUrl,
            thumbnailUrl: p.thumbnailUrl || p.imageUrl,
            aspectRatio: p.aspectRatio,
            category: p.category,
            categoryId: p.categoryId || null,
            language: p.language,
            tags: p.tags,
            isTrending: p.isTrending,
            isPremium: p.isPremium,
            downloadsCount: p.downloadsCount,
            sharesCount: p.sharesCount,
            viewsCount: p.viewsCount,
            isRecommended: p.isPreferredMatch === 1,
            createdAt: p.createdAt,
        }));

        return {
            posters: formattedPosters,
            page,
            totalPages,
            totalCount,
            personalization: {
                mode: personalizationMode,
                matchedCount,
                preferredCategories: activePreferredCategories.map((cat) => this._formatCategory(cat)),
            },
        };
    }
}

module.exports = new PreferenceService();
