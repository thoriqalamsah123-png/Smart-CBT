export type UserRole = 'super_admin' | 'admin' | 'guru' | 'pengawas' | 'peserta';

export type AccountStatus = 'active' | 'inactive';

export interface ApplicationSettings {
  appName: string;
  institutionName: string;
  description: string;
  primaryColor: string;
  logoUrl: string;
  faviconUrl: string;
  academicYear: string;
  semester: 'Ganjil' | 'Genap';
  examPeriod: string;
  allowSelfRegistration: boolean;
  defaultTabTolerance: number;
  updatedAt?: unknown;
  updatedBy?: string;
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  username?: string;
  nisNisn?: string;
  role: UserRole;
  status: AccountStatus;
  classId?: string;
  className?: string;
  batchYear?: string;
  major?: string;
  phone?: string;
  photoUrl?: string;
  inviteId?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy?: string;
}

export interface PendingUserInvite {
  id: string;
  email: string;
  displayName: string;
  username?: string;
  nisNisn?: string;
  role: Exclude<UserRole, 'super_admin'>;
  status: 'pending' | 'claimed';
  classId?: string;
  className?: string;
  batchYear?: string;
  major?: string;
  phone?: string;
  claimedUid?: string;
  claimedAt?: unknown;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AcademicYear {
  id: string;
  name: string;
  semester: 'Ganjil' | 'Genap';
  isActive: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy: string;
}

export interface ClassGroup {
  id: string;
  name: string;
  gradeLevel: string;
  batchYear?: string;
  major?: string;
  homeroomTeacher?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy: string;
}

export interface Subject {
  id: string;
  code: string;
  name: string;
  description?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy: string;
}

export type QuestionType =
  | 'multiple_choice'
  | 'complex_multiple_choice'
  | 'true_false'
  | 'matching'
  | 'short_answer'
  | 'short_essay'
  | 'essay'
  | 'image_based'
  | 'table_based'
  | 'audio_based'
  | 'video_based'
  | 'stimulus_based'
  | 'math_formula'
  | 'mixed_media';

export type DifficultyLevel = 'easy' | 'medium' | 'hard';

export type ComplexScoringMode = 'exact' | 'partial' | 'penalty';

export interface QuestionOption {
  id: string;
  label: string;
  text: string;
  mediaUrl?: string;
}

export interface MatchingPair {
  id: string;
  left: string;
  right: string;
}

export interface QuestionTableData {
  headers: string[];
  rows: string[][];
}

export interface QuestionScoringConfig {
  complexMode?: ComplexScoringMode;
  penaltyPerWrong?: number;
  caseSensitive?: boolean;
  rubric?: string;
}

export type AnswerKeyValue =
  | string
  | string[]
  | boolean
  | Record<string, string>;

export interface QuestionBank {
  id: string;
  title: string;
  subjectId: string;
  subjectName: string;
  description?: string;
  ownerId: string;
  ownerName?: string;
  visibility: 'private' | 'shared';
  questionCount?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy: string;
}

export interface QuestionItem {
  id: string;
  bankId: string;
  subjectId: string;
  subjectName?: string;
  topic?: string;
  tags?: string[];
  type: QuestionType;
  difficulty: DifficultyLevel;
  weight: number;
  status: 'draft' | 'active';
  stimulus?: string;
  prompt: string;
  mediaUrl?: string;
  mediaType?: 'none' | 'image' | 'audio' | 'video';
  tableData?: QuestionTableData;
  mathFormula?: string;
  options?: QuestionOption[];
  matchingPairs?: MatchingPair[];
  answerKey: { value: AnswerKeyValue };
  scoringConfig?: QuestionScoringConfig;
  explanation?: string;
  ownerId: string;
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy: string;
}

export interface SanitizedExamQuestion {
  id: string;
  type: QuestionType;
  difficulty: DifficultyLevel;
  weight: number;
  stimulus?: string;
  prompt: string;
  mediaUrl?: string;
  mediaType?: 'none' | 'image' | 'audio' | 'video';
  tableData?: QuestionTableData;
  mathFormula?: string;
  options?: QuestionOption[];
  matchingLefts?: { id: string; text: string }[];
  matchingRights?: string[];
  order: number;
}

export type ExamMode =
  | 'tryout'
  | 'scheduled'
  | 'practice'
  | 'token'
  | 'class'
  | 'combined'
  | 'remedial';

export type ExamStatus = 'draft' | 'published' | 'ongoing' | 'completed' | 'archived';

export interface ExamConfig {
  id: string;
  title: string;
  description?: string;
  mode: ExamMode;
  subjectId: string;
  subjectName?: string;
  teacherId: string;
  teacherName?: string;
  academicYear?: string;
  semester?: 'Ganjil' | 'Genap';
  targetClassIds?: string[];
  startTime?: string;
  endTime?: string;
  durationMinutes: number;
  questionCount: number;
  passingScore: number;
  shuffleQuestions?: boolean;
  shuffleOptions?: boolean;
  allowBackNavigation?: boolean;
  maxAttempts?: number;
  requireToken?: boolean;
  tokenHash?: string;
  requirePassword?: boolean;
  passwordHash?: string;
  instructions?: string;
  status: ExamStatus;
  publishResults?: boolean;
  showRanking?: boolean;
  showAnswersAfterSubmit?: boolean;
  tabSwitchTolerance?: number;
  allowProctorExtraTime?: boolean;
  hasEssayQuestions?: boolean;
  totalMaxScore?: number;
  roomName?: string;
  roomLocation?: string;
  sessionLabel?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy: string;
}

export interface ExamSecret {
  examId: string;
  examToken?: string;
  examPassword?: string;
  keys: Record<
    string,
    {
      type: QuestionType;
      weight: number;
      answerKey: { value: AnswerKeyValue };
      scoringConfig?: QuestionScoringConfig;
      explanation?: string;
      prompt?: string;
    }
  >;
  updatedAt?: unknown;
  updatedBy: string;
}

export interface StudentAnswerEntry {
  value: AnswerKeyValue | null;
  flagged?: boolean;
  updatedAtMs: number;
}

export interface ExamSession {
  id: string;
  examId: string;
  examTitle: string;
  userId: string;
  userName: string;
  nisNisn?: string;
  classId?: string;
  className?: string;
  attemptNumber: number;
  status: 'in_progress' | 'submitted' | 'graded' | 'terminated';
  startedAt?: unknown;
  durationMinutes: number;
  extraMinutes: number;
  submittedAt?: unknown;
  lastHeartbeatAt?: unknown;
  connectionStatus?: 'online' | 'offline';
  answeredCount?: number;
  totalQuestions: number;
  tabSwitchCount?: number;
  refreshCount?: number;
  deviceSessionId?: string;
  questionOrder?: string[];
  tokenHashAttempt?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface QuestionBreakdownItem {
  questionId: string;
  type: QuestionType;
  promptPreview: string;
  studentAnswer: AnswerKeyValue | null;
  correctAnswer?: AnswerKeyValue;
  earnedScore: number;
  maxScore: number;
  isCorrect: boolean;
  needsManualGrading: boolean;
  teacherNote?: string;
}

export interface ScoreAuditEntry {
  editedBy: string;
  editedByName: string;
  previousScore: number;
  newScore: number;
  reason: string;
  timestampIso: string;
}

export interface ExamResult {
  id: string;
  examId: string;
  examTitle: string;
  subjectName?: string;
  userId: string;
  userName: string;
  nisNisn?: string;
  classId?: string;
  className?: string;
  sessionId: string;
  attemptNumber?: number;
  objectiveScore?: number;
  essayScore?: number;
  totalScore: number;
  rawScore?: number;
  maxRawScore?: number;
  correctCount?: number;
  wrongCount?: number;
  unansweredCount?: number;
  kkm?: number;
  passed: boolean;
  gradingStatus: 'pending_auto' | 'pending_essay' | 'graded';
  published: boolean;
  questionBreakdown?: QuestionBreakdownItem[];
  auditLog?: ScoreAuditEntry[];
  gradedBy?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AnnouncementItem {
  id: string;
  title: string;
  content: string;
  priority: 'info' | 'important' | 'urgent';
  targetRole: 'all' | 'peserta' | 'guru' | 'pengawas';
  pinned?: boolean;
  authorId: string;
  authorName?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface NotificationItem {
  id: string;
  recipientId: string;
  targetRole: 'all' | 'peserta' | 'guru' | 'pengawas' | 'admin';
  type: 'exam_new' | 'schedule_change' | 'result_published' | 'exam_starting' | 'system';
  title: string;
  message: string;
  examId?: string;
  isRead: boolean;
  createdAt?: unknown;
  createdBy: string;
}

export interface ActivityLogItem {
  id: string;
  userId: string;
  userName: string;
  userRole?: string;
  action: string;
  category: 'auth' | 'exam' | 'proctor' | 'bank' | 'admin' | 'backup';
  targetId?: string;
  examId?: string;
  details?: string;
  severity: 'info' | 'warning' | 'alert';
  createdAt?: unknown;
}

export interface ProctorIncidentItem {
  id: string;
  examId: string;
  examTitle?: string;
  sessionId?: string;
  studentId: string;
  studentName?: string;
  supervisorId?: string;
  supervisorName?: string;
  type: 'tab_switch' | 'disconnect' | 'refresh' | 'device_conflict' | 'manual_report' | 'extra_time';
  description: string;
  severity: 'low' | 'medium' | 'high';
  resolved: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DocxParseItem {
  tempId: string;
  order: number;
  type: QuestionType;
  prompt: string;
  stimulus?: string;
  options: QuestionOption[];
  matchingPairs?: MatchingPair[];
  answerKey: AnswerKeyValue;
  weight: number;
  difficulty: DifficultyLevel;
  explanation?: string;
  mediaUrl?: string;
  mediaType?: 'none' | 'image';
  isValid: boolean;
  warnings: string[];
}

export interface DocxParseReport {
  totalDetected: number;
  successCount: number;
  failedCount: number;
  imagesExtracted: number;
  byType: Record<string, number>;
  errors: string[];
}
