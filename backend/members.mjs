export const memberRoles = ['admin', 'priest', 'staff', 'teacher'];
export const canGrantAccess = (user) => ['admin', 'priest'].includes(user.role) || (user.role === 'staff' && Boolean(user.admin_access));
export const googleEmail = (email) => /^[^\s@]+@(?:[a-z0-9-]+\.)+[a-z]{2,}$/i.test(email);
