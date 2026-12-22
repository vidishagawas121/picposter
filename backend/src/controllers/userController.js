const mongoose = require('mongoose');
const User = require('../models/User');
const UserCreation = require('../models/UserCreation');
const Poster = require('../models/Poster');
const imageService = require('../services/imageService');
const preferenceService = require('../services/preferenceService');
const AppError = require('../utils/appError');
const { sendSuccess } = require('../utils/apiResponse');
const catchAsync = require('../utils/catchAsync');

/**
 * @desc    Get current user profile
 * @route   GET /api/v1/user/profile
 * @access  Private
 */
const getProfile = catchAsync(async (req, res) => {
    const [user, prefs] = await Promise.all([
        User.findById(req.user._id),
        preferenceService.getUserPreferences(req.user._id),
    ]);

    return sendSuccess(res, 200, 'User profile fetched successfully', {
        id: user._id,
        _id: user._id,
        mobile: user.mobile,
        name: user.name,
        email: user.email,
        profilePhoto: user.profilePhoto,
        preferredLanguage: user.preferredLanguage,
        isVerified: user.isVerified,
        role: user.role,
        savedTemplates: user.savedTemplates,
        preferredCategories: prefs.preferredCategories,
        preferredCategoryIds: prefs.preferredCategoryIds,
        interestPopupShown: prefs.interestPopupShown,
        interestPopupSkipped: prefs.interestPopupSkipped,
        shouldShowInterestPopup: prefs.shouldShowPopup,
        preferencesUpdatedAt: prefs.preferencesUpdatedAt,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
    });
});

/**
 * @desc    Update user profile details (Self-service profile edit)
 * @route   PUT /api/v1/user/profile
 * @access  Private (Normal authenticated user via JWT)
 */
const updateProfile = catchAsync(async (req, res, next) => {
    const { name, email, preferredLanguage, profilePhoto } = req.body;
    const updateData = {};

    // Validate and sanitize allowed fields
    if (name !== undefined) {
        if (typeof name !== 'string' || name.trim().length === 0) {
            return next(new AppError('Name cannot be empty', 400, 'VALIDATION_ERROR'));
        }
        if (name.trim().length > 100) {
            return next(new AppError('Name cannot exceed 100 characters', 400, 'VALIDATION_ERROR'));
        }
        updateData.name = name.trim();
    }

    if (email !== undefined) {
        updateData.email = typeof email === 'string' ? email.trim().toLowerCase() : '';
    }

    if (preferredLanguage !== undefined) {
        const allowedLanguages = ['English', 'Hindi', 'Marathi', 'Gujarati', 'Punjabi', 'Tamil', 'Telugu', 'Bengali'];
        if (!allowedLanguages.includes(preferredLanguage)) {
            return next(
                new AppError(
                    `Invalid preferredLanguage. Allowed values: ${allowedLanguages.join(', ')}`,
                    400,
                    'VALIDATION_ERROR'
                )
            );
        }
        updateData.preferredLanguage = preferredLanguage;
    }

    if (profilePhoto !== undefined && typeof profilePhoto === 'string') {
        updateData.profilePhoto = profilePhoto.trim();
    }

    // Security: STRICTLY update only req.user._id (derived from validated JWT).
    // Disallows client tampering with userId or protected fields (role, isActive, isVerified, mobile).
    const user = await User.findByIdAndUpdate(req.user._id, updateData, {
        returnDocument: 'after',
        runValidators: true,
    });

    if (!user) {
        return next(new AppError('User not found', 404, 'USER_NOT_FOUND'));
    }

    return sendSuccess(res, 200, 'User profile updated successfully', {
        id: user._id,
        _id: user._id,
        mobile: user.mobile,
        name: user.name,
        email: user.email,
        profilePhoto: user.profilePhoto,
        preferredLanguage: user.preferredLanguage,
        isVerified: user.isVerified,
        role: user.role,
        updatedAt: user.updatedAt,
    });
});

/**
 * @desc    Upload / update user avatar photo
 * @route   POST /api/v1/user/photo
 * @access  Private
 */
const uploadPhoto = catchAsync(async (req, res, next) => {
    if (!req.file) {
        return next(new AppError('Please upload an image file', 400, 'NO_FILE_PROVIDED'));
    }

    const photoUrl = await imageService.processProfilePhoto(req.file.buffer, req);

    const user = await User.findByIdAndUpdate(
        req.user._id,
        { profilePhoto: photoUrl },
        { returnDocument: 'after' }
    );

    return sendSuccess(res, 200, 'Profile photo updated successfully', {
        photoUrl,
        user: {
            id: user._id,
            _id: user._id,
            profilePhoto: user.profilePhoto,
        },
    });
});

/**
 * @desc    Get user customized / saved creations
 * @route   GET /api/v1/user/creations
 * @access  Private
 */
const getCreations = catchAsync(async (req, res) => {
    const page = parseInt(req.query.page, 10) || 1;
    const limit = parseInt(req.query.limit, 10) || 20;
    const skip = (page - 1) * limit;

    const [creations, totalCount] = await Promise.all([
        UserCreation.find({ userId: req.user._id })
            .populate('posterId')
            .sort({ savedAt: -1 })
            .skip(skip)
            .limit(limit),
        UserCreation.countDocuments({ userId: req.user._id }),
    ]);

    const totalPages = Math.ceil(totalCount / limit) || 1;

    return sendSuccess(
        res,
        200,
        'User creations fetched successfully',
        creations,
        { page, totalPages, totalCount }
    );
});

/**
 * @desc    Save customized banner / creation
 * @route   POST /api/v1/user/creations
 * @access  Private
 */
const createCreation = catchAsync(async (req, res, next) => {
    let customizedImageUrl = req.body.customizedImageUrl;

    // If an image file is uploaded
    if (req.file) {
        customizedImageUrl = await imageService.processUserCreation(req.file.buffer, req);
    }

    if (!customizedImageUrl) {
        return next(new AppError('Customized image URL or image file is required', 400, 'NO_IMAGE_PROVIDED'));
    }

    const { posterId, customText } = req.body;

    const creation = await UserCreation.create({
        userId: req.user._id,
        posterId: posterId || null,
        customizedImageUrl,
        customText: customText || '',
        savedAt: new Date(),
    });

    return sendSuccess(res, 201, 'Creation saved successfully', creation);
});

/**
 * @desc    Get user bookmarked / saved templates
 * @route   GET /api/v1/user/saved-templates
 * @access  Private
 */
const getSavedTemplates = catchAsync(async (req, res) => {
    const user = await User.findById(req.user._id).populate({
        path: 'savedTemplates',
        match: { isActive: true },
    });

    return sendSuccess(res, 200, 'Saved templates fetched successfully', user.savedTemplates || []);
});

/**
 * @desc    Save / bookmark a template
 * @route   POST /api/v1/user/saved-templates/:id
 */
const saveTemplate = catchAsync(async (req, res, next) => {
    const posterId = req.params.id;
    const body = req.body || {};
    const query = req.query || {};
    const imageUrl = body.imageUrl || query.imageUrl || (typeof posterId === 'string' && posterId.startsWith('http') ? posterId : null);
    const title = body.title || query.title || 'Saved Template';
    const category = body.category || query.category || 'General';

    let poster = null;
    if (mongoose.Types.ObjectId.isValid(posterId)) {
        poster = await Poster.findById(posterId);
    }
    if (!poster && imageUrl) {
        poster = await Poster.findOne({ imageUrl });
    }
    if (!poster && imageUrl) {
        poster = await Poster.create({
            title,
            imageUrl,
            category,
            language: req.body.language || 'English',
        });
    }

    if (!poster) {
        return next(new AppError('Poster template not found', 404, 'POSTER_NOT_FOUND'));
    }

    const user = await User.findById(req.user._id);
    const targetId = poster._id;

    if (!user.savedTemplates.some((id) => id.toString() === targetId.toString())) {
        user.savedTemplates.push(targetId);
        await user.save();
    }

    return sendSuccess(res, 200, 'Template saved to bookmarks', {
        savedTemplates: user.savedTemplates,
        poster,
    });
});

/**
 * @desc    Unsave / remove bookmark template
 * @route   DELETE /api/v1/user/saved-templates/:id
 * @access  Private
 */
const unsaveTemplate = catchAsync(async (req, res) => {
    const posterId = req.params.id;
    const imageUrl = req.body?.imageUrl || req.query?.imageUrl;

    let targetId = posterId;
    if (!mongoose.Types.ObjectId.isValid(posterId) && imageUrl) {
        const poster = await Poster.findOne({ imageUrl });
        if (poster) targetId = poster._id;
    }

    const user = await User.findByIdAndUpdate(
        req.user._id,
        { $pull: { savedTemplates: targetId } },
        { new: true }
    );

    return sendSuccess(res, 200, 'Template removed from bookmarks', {
        savedTemplates: user.savedTemplates,
    });
});

/**
 * @desc    Get user category preferences and one-time popup eligibility
 * @route   GET /api/v1/user/preferences
 * @access  Private
 */
const getPreferences = catchAsync(async (req, res) => {
    const prefs = await preferenceService.getUserPreferences(req.user._id);
    return sendSuccess(res, 200, 'User preferences fetched successfully', prefs);
});

/**
 * @desc    Save or update user preferred categories (onboarding or Profile -> Edit Interests)
 * @route   PUT /api/v1/user/preferences
 * @access  Private
 */
const updatePreferences = catchAsync(async (req, res) => {
    const prefs = await preferenceService.saveUserPreferences(req.user._id, req.body);
    return sendSuccess(res, 200, 'User preferences updated successfully', prefs);
});

/**
 * @desc    Record that user skipped the one-time category selection popup
 * @route   POST /api/v1/user/preferences/skip
 * @access  Private
 */
const skipPreferencesPopup = catchAsync(async (req, res) => {
    const prefs = await preferenceService.skipInterestPopup(req.user._id);
    return sendSuccess(res, 200, 'Category selection popup skipped', prefs);
});

module.exports = {
    getProfile,
    updateProfile,
    uploadPhoto,
    getCreations,
    createCreation,
    getSavedTemplates,
    saveTemplate,
    unsaveTemplate,
    getPreferences,
    updatePreferences,
    skipPreferencesPopup,
};
