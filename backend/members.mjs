export const memberRoles = ['admin', 'board', 'priest', 'staff', 'teacher'];
export const canGrantAccess = (role) => ['admin', 'board', 'priest'].includes(role);
export const googleEmail = (email) => /^[^\s@]+@(?:[a-z0-9-]+\.)+[a-z]{2,}$/i.test(email);
