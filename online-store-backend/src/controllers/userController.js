/**
 * Controller xác thực & quản lý người dùng
 * Xử lý: login, register, profile, user list, soft/hard delete
 * Hỗ trợ JWT authentication, role-based authorization (user/admin/super-admin)
 */
const asyncHandler = require('express-async-handler');
const {
    generateToken,
    generateTokenPair,
    ACCESS_TOKEN_SECRET,
    REFRESH_TOKEN_SECRET,
    JWT_ALGORITHM,
    REFRESH_TOKEN_COOKIE_MAX_AGE_MS,
} = require('../utils/generateToken');
const { generatePasswordResetToken } = require('../utils/resetTokenGenerator');
const { sendVerificationEmail, sendResetPasswordEmail } = require('../services/emailService');
const { OAuth2Client } = require('google-auth-library');
const User = require('../models/User');
const adminUserGovernanceService = require('../services/adminUserGovernanceService');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { getMessage } = require('../i18n/messages');
const { getDefaultLanguage, isSupportedLanguage } = require('../config/languageInventory');
const { validateR2AssetReference, deleteR2Assets } = require('../services/r2AssetService');
const { getStorefrontOrigin } = require('../services/storefrontOriginService');

const getStorefrontLink = async (path, query = {}) => {
  const url = new URL(path, await getStorefrontOrigin());
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
  return url.toString();
};

const cleanupUserAvatar = async asset => {
  if (asset?.storageProvider !== 'r2') return { deleted: false, skipped: true };
  return deleteR2Assets([asset]);
};

const parseAssetReference = value => {
  if (!value) return null;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
};

const createUserError = (lang, code, messageKey) => {
  const error = new Error(getMessage(lang, messageKey));
  error.errorCode = code;
  return error;
};

const getAuthVersionFilter = authVersion => authVersion === '0'
  ? { $or: [{ authVersion: '0' }, { authVersion: { $exists: false } }] }
  : { authVersion };

const getRefreshTokenCookieOptions = async (sameSite = 'lax') => {
  const options = {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite,
    path: '/',
  };
  if (process.env.NODE_ENV === 'production') {
    const origin = await getStorefrontOrigin();
    if (origin) options.domain = new URL(origin).hostname.replace(/^www\./, '');
  }
  return options;
};

/**
 * Xác thực người dùng và cấp JWT token
 * @route POST /api/users/login
 * @access Public
 */
const authUser = asyncHandler(async (req, res) => {
    let stage = 'user_lookup';
    try {
        const { email, password } = req.body;
        const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
        const user = await User.findOne({ email: normalizedEmail, isDeleted: false }).select('+authVersion');

        stage = 'password_verification';
        if (user && (await user.matchPassword(password))) {
            const currentAuthVersion = user.authVersion || '0';
            stage = 'token_generation';
            const authVersion = crypto.randomUUID();
            const { accessToken, refreshToken, refreshTokenId } = generateTokenPair(user._id, user.role, authVersion);
            stage = 'session_update';
            const sessionResult = await User.updateOne(
                { _id: user._id, isDeleted: false, ...getAuthVersionFilter(currentAuthVersion) },
                { $set: { authVersion, refreshTokenId } },
            );
            if (sessionResult.modifiedCount !== 1) {
                res.status(401);
                throw new Error(getMessage(req.lang, 'auth-messages.invalidEmailPassword'));
            }

            stage = 'refresh_cookie';
            // Lưu refresh token trong cookie HttpOnly để JavaScript không thể đọc trực tiếp.
            res.cookie('refreshToken', refreshToken, {
                ...(await getRefreshTokenCookieOptions(['admin', 'super-admin'].includes(user.role) ? 'strict' : 'lax')),
                maxAge: REFRESH_TOKEN_COOKIE_MAX_AGE_MS,
            });

            // Chỉ trả access token trong body; frontend dựng URL đầy đủ cho profileImage theo BACKEND_URL.
            res.json({
                _id: user._id,
                username: user.username,
                email: user.email,
                name: user.name,
                phone: user.phone,
                address: user.address,
                profileImage: user.profileImage,
                role: user.role,
                token: accessToken,
                accessToken,
            });
        } else {
            res.status(401);
            throw new Error(getMessage(req.lang, 'auth-messages.invalidEmailPassword'));
        }
    } catch (error) {
        if (error && typeof error === 'object') error.authDiagnosticStage = stage;
        throw error;
    }
});

/**
 * Đăng ký tài khoản người dùng mới
 * Role mặc định là 'user', không cho phép tự chọn
 * @route POST /api/users
 * @access Public
 */
const registerUser = asyncHandler(async (req, res) => {
    let { email, password, name } = req.body;

    // Tự động tạo username từ email
    // Lấy phần trước @ của email và thay non-alphanumeric thành _
    const username = email.split('@')[0].replace(/[^a-zA-Z0-9_-]/g, '_');

    const userExists = await User.findOne({ email });

    if (userExists) {
        res.status(400);
        throw createUserError(req.lang, 'USER_ALREADY_EXISTS', 'user-messages.user_already_exists');
    }

    const { token: verificationToken, hashedToken, expires } = generatePasswordResetToken();

    const user = await User.create({
        username,
        email,
        password,
        name: name || null,
        emailVerificationToken: hashedToken,
        emailVerificationExpire: expires,
        isEmailVerified: false,
    });

    if (user) {
        const authVersion = user.authVersion || '0';
        const { accessToken, refreshToken, refreshTokenId } = generateTokenPair(user._id, user.role, authVersion);
        const sessionResult = await User.updateOne(
            { _id: user._id, isDeleted: false, ...getAuthVersionFilter(authVersion) },
            { $set: { refreshTokenId } },
        );
        if (sessionResult.modifiedCount !== 1) {
            res.status(409);
            throw createUserError(req.lang, 'SESSION_CHANGED_RETRY', 'auth-messages.tokenRevoked');
        }

        // Lưu refresh token trong cookie HttpOnly để JavaScript không thể đọc trực tiếp.
        res.cookie('refreshToken', refreshToken, {
            ...(await getRefreshTokenCookieOptions(['admin', 'super-admin'].includes(user.role) ? 'strict' : 'lax')),
            maxAge: REFRESH_TOKEN_COOKIE_MAX_AGE_MS,
        });

        // Gửi email xác minh
        try {
            const verificationUrl = await getStorefrontLink('/verify-email', { token: verificationToken });
            await sendVerificationEmail(user.email, verificationUrl, req.lang);
        } catch (emailError) {
            console.warn('⚠️ Email verification could not be sent:', emailError.message);
            // Không chặn đăng ký khi gửi email lỗi; người dùng có thể yêu cầu gửi lại.
        }

        res.status(201).json({
            _id: user._id,
            username: user.username,
            email: user.email,
            name: user.name,
            phone: user.phone,
            address: user.address,
            profileImage: user.profileImage,
            role: user.role,
            isEmailVerified: user.isEmailVerified,
            token: accessToken,
            accessToken,
            message: getMessage(req.lang, 'user-messages.registrationSuccess'),
        });
    } else {
        res.status(400);
        throw new Error(getMessage(req.lang, 'user-messages.invalidData'));
    }
});

/**
 * Lấy thông tin profile của người dùng hiện tại
 * @route GET /api/users/profile
 * @access Private
 */
const getUserProfile = asyncHandler(async (req, res) => {
    const user = await User.findById(req.user._id);

    if (user) {
        res.json({
            _id: user._id,
            username: user.username,
            email: user.email,
            name: user.name,
            phone: user.phone,
            address: user.address,
            profileImage: user.profileImage,
            role: user.role,
        });
    } else {
        res.status(404);
        throw new Error(getMessage(req.lang, 'user-messages.notFound'));
    }
});

/**
 * Cập nhật thông tin profile của người dùng hiện tại
 * Hỗ trợ cập nhật: username, email, password
 * @route PUT /api/users/profile
 * @access Private
 */
const updateUserProfile = asyncHandler(async (req, res) => {
    const user = await User.findById(req.user._id).select('+authVersion +refreshTokenId');

    if (user) {
        user.username = req.body.username || user.username;
        const requestedEmail = typeof req.body.email === 'string'
            ? req.body.email.trim().toLowerCase()
            : user.email;
        const emailChanged = requestedEmail !== user.email;
        let verificationToken;
        if (emailChanged) {
            const existingUser = await User.findOne({ email: requestedEmail, _id: { $ne: user._id } });
            if (existingUser) {
                res.status(409);
                throw createUserError(req.lang, 'USER_ALREADY_EXISTS', 'user-messages.user_already_exists');
            }
            user.email = requestedEmail;
            user.isEmailVerified = false;
            const { token, hashedToken, expires } = generatePasswordResetToken();
            verificationToken = token;
            user.emailVerificationToken = hashedToken;
            user.emailVerificationExpire = expires;
        }
        user.name = req.body.name || user.name;
        user.phone = req.body.phone || user.phone;
        user.address = req.body.address || user.address;
        const passwordChanged = !!req.body.password;
        let passwordSession;
        let updatedUser;

        if (passwordChanged) {
            const authVersion = crypto.randomUUID();
            passwordSession = generateTokenPair(user._id, user.role, authVersion);
            const updates = {
                username: user.username,
                email: user.email,
                name: user.name,
                phone: user.phone,
                address: user.address,
                isEmailVerified: user.isEmailVerified,
                password: await bcrypt.hash(req.body.password, 12),
                authVersion,
                refreshTokenId: passwordSession.refreshTokenId,
            };
            if (emailChanged) {
                updates.emailVerificationToken = user.emailVerificationToken;
                updates.emailVerificationExpire = user.emailVerificationExpire;
            }

            updatedUser = await User.findOneAndUpdate(
                { _id: user._id, isDeleted: false, ...getAuthVersionFilter(user.authVersion || '0') },
                { $set: updates },
                { new: true, runValidators: true },
            );
            if (!updatedUser) {
                res.status(409);
                throw createUserError(req.lang, 'SESSION_CHANGED_RETRY', 'auth-messages.tokenRevoked');
            }

            res.cookie('refreshToken', passwordSession.refreshToken, {
                ...(await getRefreshTokenCookieOptions(['admin', 'super-admin'].includes(user.role) ? 'strict' : 'lax')),
                maxAge: REFRESH_TOKEN_COOKIE_MAX_AGE_MS,
            });
        } else {
            updatedUser = await user.save();
        }

        if (emailChanged) {
            try {
                const verificationUrl = await getStorefrontLink('/verify-email', { token: verificationToken });
                await sendVerificationEmail(updatedUser.email, verificationUrl, req.lang);
            } catch (emailError) {
                console.warn('Email verification could not be sent:', emailError.message);
            }
        }

        const accessToken = passwordSession?.accessToken || generateToken(updatedUser._id, updatedUser.authVersion || '0');
        res.json({
            _id: updatedUser._id,
            username: updatedUser.username,
            email: updatedUser.email,
            name: updatedUser.name,
            phone: updatedUser.phone,
            address: updatedUser.address,
            profileImage: updatedUser.profileImage,
            role: updatedUser.role,
            isEmailVerified: updatedUser.isEmailVerified,
            token: accessToken,
            accessToken,
        });
    } else {
        res.status(404);
        throw new Error(getMessage(req.lang, 'user-messages.notFound'));
    }
});

/**
 * Lấy danh sách tất cả người dùng (Admin only)
 * Hỗ trợ phân trang, tìm kiếm theo username/email, lọc theo deleted status
 * @route GET /api/users?deleted=true|false&pageSize=10&pageNumber=1
 * @access Private/Admin
 */
const getUsers = asyncHandler(async (req, res) => {
    const pageSize = parseInt(req.query.pageSize) || 10;
    const page = parseInt(req.query.pageNumber) || 1;
    const showDeleted = req.query.deleted === 'true';

    const keyword = req.query.keyword
        ? {
              $or: [
                  { username: { $regex: req.query.keyword, $options: 'i' } },
                  { email: { $regex: req.query.keyword, $options: 'i' } },
              ],
          }
        : {};

    const filter = { ...keyword, isDeleted: showDeleted };
    const count = await User.countDocuments(filter);
    const users = await User.find(filter)
        .limit(pageSize)
        .skip(pageSize * (page - 1));

    res.json({ users, page, pages: Math.ceil(count / pageSize) });
});

/**
 * Lấy chi tiết người dùng theo ID (Admin only)
 * @route GET /api/users/:id
 * @access Private/Admin
 */
const getUserById = asyncHandler(async (req, res) => {
    const user = await User.findOne({ _id: req.params.id, isDeleted: false }).select('-password');

    if (user) {
        res.json(user);
    } else {
        res.status(404);
        throw new Error(getMessage(req.lang, 'user-messages.notFound'));
    }
});

/**
 * Cập nhật thông tin người dùng (Admin only)
 * Cho phép thay đổi: username, email, role
 * @route PUT /api/users/:id
 * @access Private/Admin
 */
const updateUser = asyncHandler(async (req, res) => {
    const updatedUser = await adminUserGovernanceService.updateManagedUser(
        req.user._id,
        req.params.id,
        req.body,
        req.lang,
    );

    if (!updatedUser) {
        res.status(404);
        throw new Error(getMessage(req.lang, 'user-messages.notFound'));
    }

    res.json({
        _id: updatedUser._id,
        username: updatedUser.username,
        email: updatedUser.email,
        role: updatedUser.role,
    });
});

/**
 * Xóa mềm người dùng (Admin only)
 * Người dùng vẫn tồn tại trong DB nhưng không hiển thị
 * @route DELETE /api/users/:id
 * @access Private/Admin
 */
const deleteUser = asyncHandler(async (req, res) => {
    const result = await adminUserGovernanceService.softDeleteManagedUser(
        req.user._id,
        req.params.id,
        req.lang,
    );

    if (result === null) {
        res.status(404);
        throw new Error(getMessage(req.lang, 'user-messages.notFound'));
    }

    await cleanupUserAvatar(result.asset);
    res.json({ message: getMessage(req.lang, 'admin-controllers-messages.user_removed') });
});

/**
 * Xóa cứng người dùng (Admin only)
 * Xóa vĩnh viễn khỏi database + xóa file avatar nếu có
 * @route DELETE /api/users/:id/hard
 * @access Private/Admin
 */
const hardDeleteUser = asyncHandler(async (req, res) => {
    const defaultLang = getDefaultLanguage();
    const lang = (req.query.lang || req.lang || defaultLang.code).toLowerCase();
    const result = await adminUserGovernanceService.hardDeleteManagedUser(
        req.user._id,
        req.params.id,
        lang,
    );

    if (result === null) {
        res.status(404);
        throw new Error(getMessage(lang, 'user-messages.notFound'));
    }

    await cleanupUserAvatar(result.asset);
    res.json({ message: getMessage(lang, 'user-messages.hardDeleteSuccess') });
});

/**
 * Khôi phục người dùng đã xóa mềm (Admin only)
 * Set isDeleted = false để đưa user về trạng thái active
 * @route PUT /api/users/:id/restore
 * @access Private/Admin
 */
const restoreUser = asyncHandler(async (req, res) => {
    const result = await adminUserGovernanceService.restoreManagedUser(
        req.user._id,
        req.params.id,
        req.lang,
    );

    if (!result) {
        res.status(404);
        throw new Error(getMessage(req.lang, 'user-messages.notFound'));
    }

    if (result.alreadyActive) {
        res.status(400);
        throw new Error(getMessage(req.lang, 'user-messages.notDeleted'));
    }

    res.json({ message: getMessage(req.lang, 'user-messages.restoreSuccess'), user: result.user });
});

/**
 * Gửi liên kết đặt lại mật khẩu nếu email tồn tại.
 * @route POST /api/users/forgot-password
 * @access Public
 */
const forgotPassword = asyncHandler(async (req, res) => {
    const normalizedEmail = typeof req.body.email === 'string'
        ? req.body.email.trim().toLowerCase()
        : '';

    if (!normalizedEmail) {
        res.status(400);
        throw new Error(getMessage(req.lang, 'admin-controllers-messages.email_required'));
    }

    const user = await User.findOne({ email: normalizedEmail, isDeleted: false });

    if (!user) {
        // Trả cùng thông báo để không tiết lộ email có tài khoản hay không.
        res.json({
            message: getMessage(req.lang, 'user-messages.passwordResetEmailSent'),
        });
        return;
    }

    const { token, hashedToken, expires } = generatePasswordResetToken();

    // Chỉ lưu hash để token gốc không xuất hiện trong cơ sở dữ liệu.
    user.passwordResetToken = hashedToken;
    user.passwordResetExpire = expires;
    await user.save();

    // Gửi liên kết đặt lại mật khẩu qua email.
    try {
        const resetUrl = await getStorefrontLink('/reset-password', { token });
        await sendResetPasswordEmail(user.email, resetUrl, req.lang);
    } catch (emailError) {
        // Không làm lộ token nếu dịch vụ email gặp lỗi.
    }

    res.json({
        message: getMessage(req.lang, 'user-messages.passwordResetEmailSent'),
    });
});

/**
 * Reset password bằng reset token
 * @route POST /api/users/reset-password
 * @access Public (reset token required)
 */
const resetPassword = asyncHandler(async (req, res) => {
    const { token, newPassword } = req.body;

    if (
        typeof token !== 'string'
        || !/^[a-f0-9]{64}$/i.test(token)
        || typeof newPassword !== 'string'
        || newPassword.length < 6
        || newPassword.length > 128
    ) {
        res.status(400);
        throw createUserError(req.lang, 'USER_RESET_TOKEN_AND_PASSWORD_REQUIRED', 'user-messages.reset_token_and_password_required');
    }

    // So sánh hash thay vì lưu hoặc truy vấn bằng token gốc.
    const hashedToken = crypto
        .createHash('sha256')
        .update(token)
        .digest('hex');

    const hashedPassword = await bcrypt.hash(newPassword, 12);
    const updateResult = await User.updateOne(
        {
            passwordResetToken: hashedToken,
            passwordResetExpire: { $gt: new Date() },
            isDeleted: false,
        },
        {
            $set: {
                password: hashedPassword,
                passwordResetToken: null,
                passwordResetExpire: null,
                refreshTokenId: null,
                authVersion: crypto.randomUUID(),
            },
        },
    );

    if (updateResult.modifiedCount !== 1) {
        res.status(400);
        throw createUserError(req.lang, 'USER_RESET_TOKEN_INVALID', 'admin-controllers-messages.invalid_reset_token');
    }

    res.clearCookie('refreshToken', await getRefreshTokenCookieOptions());

    res.json({
        message: getMessage(req.lang, 'user-messages.passwordChangedSuccess'),
    });
});

/**
 * Xác minh email người dùng
 * @route POST /api/users/verify-email
 * @access Public (verification token required)
 */
const verifyEmail = asyncHandler(async (req, res) => {
    const { token } = req.body;

    if (!token) {
        res.status(400);
        throw createUserError(req.lang, 'USER_VERIFICATION_TOKEN_REQUIRED', 'user-messages.verification_token_required');
    }

    // So sánh hash của token xác minh.
    const hashedToken = crypto
        .createHash('sha256')
        .update(token)
        .digest('hex');

    // Chỉ chấp nhận token khớp và còn hạn sử dụng.
    const user = await User.findOne({
        emailVerificationToken: hashedToken,
        emailVerificationExpire: { $gt: new Date() },
    });

    if (!user) {
        res.status(400);
        throw createUserError(req.lang, 'USER_VERIFICATION_TOKEN_INVALID', 'admin-controllers-messages.invalid_verification_token');
    }

    // Xóa token sau khi xác minh để không thể dùng lại.
    user.isEmailVerified = true;
    user.emailVerificationToken = null;
    user.emailVerificationExpire = null;
    await user.save();

    res.json({
        message: getMessage(req.lang, 'user-messages.emailVerifiedSuccess'),
        isEmailVerified: true,
    });
});

/**
 * Gửi lại email xác minh.
 * @route POST /api/users/resend-verification
 * @access Private (authenticated users only)
 */
const resendVerificationEmail = asyncHandler(async (req, res) => {
    const user = await User.findById(req.user._id);

    if (!user) {
        res.status(404);
        throw createUserError(req.lang, 'USER_NOT_FOUND', 'user-messages.user_not_found');
    }

    if (user.isEmailVerified) {
        res.json({
            message: getMessage(req.lang, 'user-messages.emailAlreadyVerified'),
        });
        return;
    }

    const { token, hashedToken, expires } = generatePasswordResetToken();

    user.emailVerificationToken = hashedToken;
    user.emailVerificationExpire = expires;
    await user.save();

    // Gửi lại email xác minh
    try {
        const verificationUrl = await getStorefrontLink('/verify-email', { token });
        await sendVerificationEmail(user.email, verificationUrl, req.lang);
    } catch (emailError) {
        console.warn('⚠️ Verification email could not be sent:', emailError.message);
        // Cho phép người dùng yêu cầu gửi lại nếu email không được gửi.
    }

    res.json({
        message: getMessage(req.lang, 'user-messages.verificationEmailResent'),
    });
});

/**
 * Đăng xuất và thu hồi phiên bằng cách xóa cookie refresh token.
 * @route POST /api/users/logout
 * @access Public
 */
const logoutUser = asyncHandler(async (req, res) => {
    let stage = 'session_revocation';
    try {
        const sessionClaims = [];
        const accessToken = req.headers.authorization?.split(' ')[1];
        const refreshToken = req.cookies?.refreshToken;

        if (accessToken) {
            try {
                const decoded = jwt.verify(accessToken, ACCESS_TOKEN_SECRET, { algorithms: [JWT_ALGORITHM] });
                if (decoded.type === 'access' && typeof decoded.id === 'string') sessionClaims.push(decoded);
            } catch {}
        }

        if (refreshToken) {
            try {
                const decoded = jwt.verify(refreshToken, REFRESH_TOKEN_SECRET, { algorithms: [JWT_ALGORITHM] });
                if (decoded.type === 'refresh' && typeof decoded.id === 'string' && typeof decoded.jti === 'string') {
                    sessionClaims.push(decoded);
                }
            } catch {}
        }

        const uniqueClaims = new Map();
        sessionClaims.forEach(claims => {
            const authVersion = typeof claims.authVersion === 'string' ? claims.authVersion : '0';
            const key = `${claims.id}:${authVersion}`;
            const current = uniqueClaims.get(key);
            if (!current || claims.type === 'access') uniqueClaims.set(key, { ...claims, authVersion });
        });

        for (const claims of uniqueClaims.values()) {
            const versionFilter = getAuthVersionFilter(claims.authVersion);
            const filter = { _id: claims.id, ...versionFilter };
            if (claims.type === 'refresh') filter.refreshTokenId = claims.jti;

            await User.updateOne(filter, {
                $set: { refreshTokenId: null, authVersion: crypto.randomUUID() },
            });
        }

        stage = 'refresh_cookie';
        res.clearCookie('refreshToken', await getRefreshTokenCookieOptions());
        res.json({ message: getMessage(req.lang, 'user-messages.logoutSuccess') });
    } catch (error) {
        if (error && typeof error === 'object') error.authDiagnosticStage = stage;
        throw error;
    }
});

/**
 * Cấp access token mới từ refresh token trong cookie HttpOnly.
 * @route POST /api/users/refresh
 * @access Public (refresh token in httpOnly cookie)
 */
const refreshAccessToken = asyncHandler(async (req, res) => {
    // Chỉ nhận refresh token từ cookie HttpOnly, không nhận qua request body.
    const { refreshToken } = req.cookies;

    if (!refreshToken) {
        return res.status(204).end();
    }

    let decoded;
    try {
        decoded = jwt.verify(refreshToken, REFRESH_TOKEN_SECRET, { algorithms: [JWT_ALGORITHM] });
    } catch {
        res.clearCookie('refreshToken', await getRefreshTokenCookieOptions());
        res.status(401);
        throw createUserError(req.lang, 'REFRESH_TOKEN_INVALID', 'user-messages.invalid_refresh_token');
    }

    if (decoded.type !== 'refresh' || typeof decoded.jti !== 'string' || typeof decoded.id !== 'string') {
        res.clearCookie('refreshToken', await getRefreshTokenCookieOptions());
        res.status(401);
        throw createUserError(req.lang, 'REFRESH_TOKEN_INVALID', 'user-messages.invalid_refresh_token');
    }

    const user = await User.findById(decoded.id).select('+refreshTokenId +authVersion');

    if (!user || user.isDeleted) {
        res.clearCookie('refreshToken', await getRefreshTokenCookieOptions());
        res.status(401);
        throw createUserError(req.lang, 'USER_NOT_FOUND', 'user-messages.user_not_found');
    }

    const tokenAuthVersion = typeof decoded.authVersion === 'string' ? decoded.authVersion : '0';
    if (tokenAuthVersion !== (user.authVersion || '0') || !user.refreshTokenId || decoded.jti !== user.refreshTokenId) {
        res.clearCookie('refreshToken', await getRefreshTokenCookieOptions());
        res.status(401);
        throw createUserError(req.lang, 'REFRESH_TOKEN_INVALID', 'user-messages.invalid_refresh_token');
    }

    const authVersion = user.authVersion || '0';
    const { accessToken: newAccessToken, refreshToken: newRefreshToken, refreshTokenId } = generateTokenPair(user._id, user.role, authVersion);
    const rotationResult = await User.updateOne(
        { _id: user._id, refreshTokenId: decoded.jti, isDeleted: false, ...getAuthVersionFilter(authVersion) },
        { $set: { refreshTokenId } },
    );

    if (rotationResult.modifiedCount !== 1) {
        res.status(409);
        throw createUserError(req.lang, 'REFRESH_TOKEN_ROTATED', 'user-messages.invalid_refresh_token');
    }

    res.cookie('refreshToken', newRefreshToken, {
        ...(await getRefreshTokenCookieOptions()),
        maxAge: REFRESH_TOKEN_COOKIE_MAX_AGE_MS,
    });
    res.json({ accessToken: newAccessToken });
});

/**
 * Gửi email xác minh để kiểm tra cấu hình.
 * @route POST /api/users/test-email
 * @access Chỉ khả dụng trong môi trường development.
 */
const testSendEmail = asyncHandler(async (req, res) => {
    if (process.env.NODE_ENV !== 'development') {
        res.status(404);
        throw createUserError(req.lang, 'TEST_EMAIL_DISABLED', 'errors.page_not_found');
    }

    const { email } = req.body;

    if (!email) {
        res.status(400);
        throw createUserError(req.lang, 'TEST_EMAIL_EMAIL_REQUIRED', 'admin-controllers-messages.email_required');
    }

    const testToken = 'test_token_1234567890abcdef';
    const verificationUrl = await getStorefrontLink('/verify-email', { token: testToken });

    try {
        await sendVerificationEmail(email, verificationUrl, req.lang);
        res.json({
            success: true,
            code: 'TEST_EMAIL_SENT',
            message: getMessage(req.lang, 'admin-controllers-messages.test_email_sent_successfully'),
            email,
            note: getMessage(req.lang, 'admin-controllers-messages.check_email_inbox_spam'),
        });
    } catch (error) {
        console.error('[TEST_EMAIL_SEND_ERROR]', error);
        res.status(500);
        throw createUserError(req.lang, 'TEST_EMAIL_SEND_FAILED', 'errors.generic_error');
    }
});

/**
 * Cập nhật ảnh đại diện người dùng.
 * @route PUT /api/users/avatar
 * @access Private
 */
const updateUserAvatar = async ({ req, user }) => {
  const asset = parseAssetReference(req.body.avatarAsset);
  if (!asset) {
    const error = createUserError(req.lang, 'UPLOAD_ASSET_INVALID', 'admin-controllers-messages.no_file_uploaded');
    error.statusCode = 400;
    throw error;
  }

  const validatedAsset = await validateR2AssetReference(asset);
  const previousAsset = user.profileImageAsset?.toObject
    ? user.profileImageAsset.toObject()
    : user.profileImageAsset;
  user.profileImage = validatedAsset.publicUrl;
  user.profileImageAsset = validatedAsset;
  const updatedUser = await user.save();

  if (previousAsset?.storageProvider === 'r2'
    && previousAsset.storageKey !== validatedAsset.storageKey) {
    await deleteR2Assets([previousAsset]).catch(error => {
      console.warn('[USER_AVATAR] Failed to clean up previous avatar:', error.message);
    });
  }

  return updatedUser;
};

const uploadUserAvatar = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id);
  if (!user) {
    res.status(404);
    throw createUserError(req.lang, 'USER_NOT_FOUND', 'user-messages.user_not_found');
  }

  const updatedUser = await updateUserAvatar({ req, user });
  res.json({
    success: true,
    message: getMessage(req.lang, 'admin-controllers-messages.avatar_uploaded_success'),
    profileImage: updatedUser.profileImage,
    user: {
      _id: updatedUser._id,
      name: updatedUser.name,
      email: updatedUser.email,
      profileImage: updatedUser.profileImage,
    },
  });
});

const uploadManagedUserAvatar = asyncHandler(async (req, res) => {
  const user = await User.findOne({ _id: req.params.id, isDeleted: false });
  if (!user) {
    res.status(404);
    throw createUserError(req.lang, 'USER_NOT_FOUND', 'user-messages.user_not_found');
  }

  const updatedUser = await updateUserAvatar({ req, user });
  res.json({
    success: true,
    profileImage: updatedUser.profileImage,
    user: {
      _id: updatedUser._id,
      name: updatedUser.name,
      username: updatedUser.username,
      email: updatedUser.email,
      profileImage: updatedUser.profileImage,
    },
  });
});

/**
 * Chuyển hướng người dùng đến trang đăng nhập Google OAuth.
 * @route GET /api/users/auth/google
 * @access Public
 */
const googleAuth = (req, res) => {
  const clientID = process.env.GOOGLE_CLIENT_ID;
  const callbackURL = process.env.NODE_ENV === 'production'
    ? process.env.GOOGLE_CALLBACK_URL_PROD
    : process.env.GOOGLE_CALLBACK_URL_DEV;

  if (!clientID) {
    res.status(503);
    throw createUserError(req.lang, 'GOOGLE_OAUTH_UNAVAILABLE', 'errors.generic_error');
  }

  const url = `https://accounts.google.com/o/oauth2/v2/auth?client_id=${clientID}&redirect_uri=${encodeURIComponent(callbackURL)}&response_type=code&scope=profile%20email&access_type=offline&prompt=consent`;

  res.redirect(url);
};

/**
 * Xử lý callback Google OAuth, xác thực người dùng và cấp token của hệ thống.
 * @route GET /api/users/auth/google/callback
 * @access Public
 */
const googleAuthCallback = asyncHandler(async (req, res) => {
  const { code } = req.query;
  if (!code) {
    res.status(400);
    throw createUserError(req.lang, 'GOOGLE_OAUTH_CODE_REQUIRED', 'errors.generic_error');
  }

  const clientID = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const callbackURL = process.env.NODE_ENV === 'production'
    ? process.env.GOOGLE_CALLBACK_URL_PROD
    : process.env.GOOGLE_CALLBACK_URL_DEV;

  const client = new OAuth2Client(clientID, clientSecret, callbackURL);

  const { tokens } = await client.getToken(code);

  // Xác thực ID token của Google trước khi sử dụng thông tin tài khoản.
  const ticket = await client.verifyIdToken({
    idToken: tokens.id_token,
    audience: clientID,
  });
  const payload = ticket.getPayload();
  const { email, name, picture, sub: providerId } = payload;

  let user = await User.findOne({
    $or: [
      { email: email.toLowerCase() },
      { providerId, provider: 'google' }
    ]
  }).select('+authVersion');

  if (user) {
    if (user.provider === 'local') {
      user.provider = 'google';
      user.providerId = providerId;
    }
    user.lastLoginAt = new Date();
    user.lastLoginProvider = 'google';
    if (!user.profileImage && picture) {
      user.profileImage = picture;
    }
    await user.save();
  } else {
    // Mật khẩu ngẫu nhiên chỉ đáp ứng schema; đăng nhập Google không sử dụng mật khẩu này.
    const randomPassword = crypto.randomBytes(32).toString('hex');
    const username = email.split('@')[0].replace(/[^a-zA-Z0-9_-]/g, '_') + '_' + Math.floor(1000 + Math.random() * 9000);

    user = await User.create({
      username,
      email: email.toLowerCase(),
      name,
      password: randomPassword,
      profileImage: picture,
      provider: 'google',
      providerId,
      isEmailVerified: true,
      lastLoginAt: new Date(),
      lastLoginProvider: 'google',
    });
  }

  const currentAuthVersion = user.authVersion || '0';
  const authVersion = crypto.randomUUID();
  const { refreshToken, refreshTokenId } = generateTokenPair(user._id, user.role, authVersion);
  const sessionResult = await User.updateOne(
    { _id: user._id, isDeleted: false, ...getAuthVersionFilter(currentAuthVersion) },
    { $set: { authVersion, refreshTokenId } },
  );
  if (sessionResult.modifiedCount !== 1) {
    res.status(401);
    throw createUserError(req.lang, 'SESSION_CHANGED_RETRY', 'auth-messages.tokenRevoked');
  }

  // Lưu refresh token trong cookie HttpOnly để JavaScript không thể đọc trực tiếp.
  res.cookie('refreshToken', refreshToken, {
    ...(await getRefreshTokenCookieOptions(['admin', 'super-admin'].includes(user.role) ? 'strict' : 'lax')),
    maxAge: REFRESH_TOKEN_COOKIE_MAX_AGE_MS,
  });

  res.redirect(await getStorefrontLink('/login', { oauth: 'google' }));
});

/**
 * Tạo tài khoản và chỉ định vai trò bằng quyền quản trị viên.
 * @route POST /api/users/admin/create
 * @access Chỉ quản trị viên.
 */
const createUserByAdmin = asyncHandler(async (req, res) => {
  const defaultLang = getDefaultLanguage().code;
  const requestedLang = req.query.lang || defaultLang;
  const lang = isSupportedLanguage(requestedLang) ? requestedLang : defaultLang;
  const { email, username, password, role } = req.body;

  if (!email || !username || !password) {
    res.status(400);
    throw createUserError(lang, 'ADMIN_USER_FIELDS_REQUIRED', 'admin-controllers-messages.email_username_password_required');
  }

  const userExists = await User.findOne({ $or: [{ email }, { username }] });
  if (userExists) {
    res.status(400);
    throw createUserError(lang, 'ADMIN_USER_ALREADY_EXISTS', 'admin-controllers-messages.user_email_username_exists');
  }

  const validRoles = ['user', 'admin', 'super-admin'];
  const userRole = role && validRoles.includes(role) ? role : 'user';

  const user = await adminUserGovernanceService.createManagedUser(req.user._id, {
    email,
    username,
    password,
    role: userRole,
    isEmailVerified: true,
  }, lang);

  if (user) {
    res.status(201).json({
      _id: user._id,
      username: user.username,
      email: user.email,
      role: user.role,
      isEmailVerified: user.isEmailVerified,
      code: 'ADMIN_USER_CREATED',
      message: getMessage(lang, 'user-messages.user_created_success'),
      user: {
        _id: user._id,
        email: user.email,
        username: user.username,
        role: user.role,
      }
    });
  } else {
    res.status(400);
    throw new Error(getMessage(lang, 'admin-controllers-messages.invalid_user_data'));
  }
});

module.exports = {
    authUser,
    registerUser,
    getUserProfile,
    updateUserProfile,
    uploadUserAvatar,
    uploadManagedUserAvatar,
    getUsers,
    deleteUser,
    hardDeleteUser,
    restoreUser,
    getUserById,
    updateUser,
    refreshAccessToken,
    logoutUser,
    forgotPassword,
    resetPassword,
    verifyEmail,
    resendVerificationEmail,
    testSendEmail,
    googleAuth,
    googleAuthCallback,
    createUserByAdmin,
};
