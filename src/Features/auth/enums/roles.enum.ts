
export enum Roles {
    ADMIN= 'ADMIN',
    STUDENT='STUDENT',
    ALUMNI='ALUMNI',
    LECTURER='LECTURER',
    PARTNER='PARTNER',
    OTHER='OTHER',
}

/** Every non-admin account type that counts as a platform member. */
export const MEMBER_ROLES: string[] = [Roles.STUDENT, Roles.ALUMNI, Roles.LECTURER, Roles.PARTNER, Roles.OTHER];

/** Roles tied to a class year: only these graduate into alumni or join year groups by default. */
export const ACADEMIC_ROLES: string[] = [Roles.STUDENT, Roles.ALUMNI];

const ROLE_LABELS: Record<string, string> = {
    ADMIN: 'Admin',
    STUDENT: 'Student',
    ALUMNI: 'Alumni',
    LECTURER: 'Lecturer',
    PARTNER: 'Partner',
    OTHER: 'Member',
};

export function roleLabel(role: any, roleDetail?: any) {
    const key = String(role || '').toUpperCase();
    if (key === Roles.OTHER && String(roleDetail || '').trim()) return String(roleDetail).trim();
    return ROLE_LABELS[key] || 'Member';
}
