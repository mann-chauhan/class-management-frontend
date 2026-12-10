export interface Admin {
  id: number;
  userId: number;
  email: string;
  organizationName: string;
  adminCode: string;
  institutionCode?: string | null;
  isActive: boolean;
  createdAt: string;

  teacherCount: number;
  studentCount: number;
  classCount: number;
  assignedRoleCount: number;
}
