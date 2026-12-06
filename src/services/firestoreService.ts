import {
  collection,
  deleteDoc,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  where,
  writeBatch,
  type DocumentSnapshot,
} from 'firebase/firestore';
import { ref as storageRef, uploadBytes, getDownloadURL } from 'firebase/storage';
import { createUserWithEmailAndPassword, updateProfile } from 'firebase/auth';
import { db, getSecondaryAuth, storage } from '../firebase/config';
import { OperationType, handleFirestoreError } from '../firebase/errors';
import type {
  AcademicYear,
  ActivityLogItem,
  AnnouncementItem,
  ApplicationSettings,
  ClassGroup,
  ExamConfig,
  ExamResult,
  ExamSecret,
  ExamSession,
  NotificationItem,
  ProctorIncidentItem,
  QuestionBank,
  QuestionItem,
  Subject,
  UserProfile,
} from '../types';
import { generateSafeId, normalizeLookupId } from '../utils/crypto';

function stripUndefined<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined));
}

function toMillis(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'number') return val;
  if (typeof val === 'string') return Date.parse(val) || 0;
  if (
    typeof val === 'object' &&
    val !== null &&
    'toMillis' in val &&
    typeof (val as { toMillis: () => number }).toMillis === 'function'
  ) {
    return (val as { toMillis: () => number }).toMillis();
  }
  if (typeof val === 'object' && val !== null && 'seconds' in val) {
    return Number((val as { seconds: number }).seconds) * 1000;
  }
  return 0;
}

export async function logActivity(payload: {
  userId: string;
  userName: string;
  userRole?: string;
  action: string;
  category: ActivityLogItem['category'];
  targetId?: string;
  examId?: string;
  details?: string;
  severity?: ActivityLogItem['severity'];
}): Promise<void> {
  const id = generateSafeId('log');
  const path = `activity_logs/${id}`;
  try {
    await setDoc(
      doc(db, 'activity_logs', id),
      stripUndefined({
        userId: payload.userId,
        userName: payload.userName.slice(0, 120),
        userRole: payload.userRole,
        action: payload.action.slice(0, 120),
        category: payload.category,
        targetId: payload.targetId,
        examId: payload.examId,
        details: payload.details?.slice(0, 1000),
        severity: payload.severity ?? 'info',
        createdAt: serverTimestamp(),
      })
    );
  } catch (error) {
    console.warn('Activity log skipped:', error);
  }
}

export async function uploadMediaFile(
  file: File,
  folder: 'branding' | 'questions'
): Promise<string> {
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const path = `${folder}/${Date.now()}_${safeName}`;
  try {
    const fileRef = storageRef(storage, path);
    await uploadBytes(fileRef, file);
    return await getDownloadURL(fileRef);
  } catch (err) {
    // Fallback for small images (< 80KB) if Firebase Storage bucket rules are not yet initialized
    if (file.type.startsWith('image/') && file.size <= 80 * 1024) {
      return await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(err);
        reader.readAsDataURL(file);
      });
    }
    throw new Error(
      'Gagal mengunggah media ke Firebase Storage. Pastikan Firebase Storage aktif atau gunakan URL gambar/media HTTPS.'
    );
  }
}

// ============================================================================
// Application Settings
// ============================================================================
export async function saveApplicationSettings(
  settings: ApplicationSettings,
  uid: string
): Promise<void> {
  const path = 'application_settings/global';
  try {
    await setDoc(
      doc(db, 'application_settings', 'global'),
      stripUndefined({
        appName: settings.appName.trim().slice(0, 100),
        institutionName: settings.institutionName.trim().slice(0, 150),
        description: (settings.description || '').trim().slice(0, 500),
        primaryColor: settings.primaryColor,
        logoUrl: (settings.logoUrl || '').trim().slice(0, 2000),
        faviconUrl: (settings.faviconUrl || '').trim().slice(0, 2000),
        academicYear: settings.academicYear.trim().slice(0, 30),
        semester: settings.semester,
        examPeriod: (settings.examPeriod || '').trim().slice(0, 100),
        allowSelfRegistration: Boolean(settings.allowSelfRegistration),
        defaultTabTolerance: Number(settings.defaultTabTolerance ?? 3),
        updatedAt: serverTimestamp(),
        updatedBy: uid,
      })
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// ============================================================================
// Users, Classes, Subjects, Academic Years
// ============================================================================
export async function fetchUsersPaginated(options?: {
  roleFilter?: string;
  limitCount?: number;
  cursor?: DocumentSnapshot | null;
}): Promise<{ items: UserProfile[]; lastDoc: DocumentSnapshot | null }> {
  const path = 'users';
  const lim = options?.limitCount ?? 50;
  const hasRoleFilter = Boolean(options?.roleFilter && options.roleFilter !== 'all');
  try {
    const constraints = [];
    if (hasRoleFilter && options?.roleFilter) {
      constraints.push(where('role', '==', options.roleFilter));
    } else {
      constraints.push(orderBy('createdAt', 'desc'));
      if (options?.cursor) {
        constraints.push(startAfter(options.cursor));
      }
    }
    constraints.push(limit(lim));

    const q = query(collection(db, 'users'), ...constraints);
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => ({ ...(d.data() as UserProfile), uid: d.id }));
    if (hasRoleFilter) {
      items.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
    }
    return {
      items,
      lastDoc: snap.docs.length ? snap.docs[snap.docs.length - 1] : null,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function provisionUserWithCredentials(
  payload: {
    displayName: string;
    email: string;
    password: string;
    username?: string;
    nisNisn?: string;
    role: UserProfile['role'];
    classId?: string;
    className?: string;
    batchYear?: string;
    major?: string;
    phone?: string;
  },
  adminUid: string
): Promise<UserProfile> {
  const secAuth = getSecondaryAuth();
  const cred = await createUserWithEmailAndPassword(
    secAuth,
    payload.email.trim().toLowerCase(),
    payload.password
  );
  await updateProfile(cred.user, { displayName: payload.displayName.trim() });
  await secAuth.signOut();

  const uid = cred.user.uid;
  const userDocData = stripUndefined({
    uid,
    email: payload.email.trim().toLowerCase(),
    displayName: payload.displayName.trim().slice(0, 120),
    username: payload.username?.trim().toLowerCase() || undefined,
    nisNisn: payload.nisNisn?.trim() || undefined,
    role: payload.role,
    status: 'active',
    classId: payload.classId || undefined,
    className: payload.className || undefined,
    batchYear: payload.batchYear || undefined,
    major: payload.major || undefined,
    phone: payload.phone || undefined,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdBy: adminUid,
  });

  try {
    await setDoc(doc(db, 'users', uid), userDocData);
    if (payload.username?.trim()) {
      const k = normalizeLookupId(payload.username, 'username');
      await setDoc(doc(db, 'account_lookup', k), {
        uid,
        email: payload.email.trim().toLowerCase(),
        identifier: payload.username.trim().toLowerCase(),
        identifierType: 'username',
        active: true,
        updatedAt: serverTimestamp(),
      });
    }
    if (payload.nisNisn?.trim()) {
      const k = normalizeLookupId(payload.nisNisn, 'nisn');
      await setDoc(doc(db, 'account_lookup', k), {
        uid,
        email: payload.email.trim().toLowerCase(),
        identifier: payload.nisNisn.trim(),
        identifierType: 'nisn',
        active: true,
        updatedAt: serverTimestamp(),
      });
    }
    return userDocData as unknown as UserProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `users/${uid}`);
  }
}

export async function updateUserProfileRecord(
  uid: string,
  updates: Partial<UserProfile>
): Promise<void> {
  const path = `users/${uid}`;
  try {
    const clean = stripUndefined({
      ...updates,
      updatedAt: serverTimestamp(),
    });
    delete clean.uid;
    delete clean.createdAt;
    await updateDoc(doc(db, 'users', uid), clean);

    if (updates.status !== undefined || updates.email !== undefined) {
      const snap = await getDoc(doc(db, 'users', uid));
      if (snap.exists()) {
        const u = snap.data() as UserProfile;
        if (u.username) {
          await setDoc(doc(db, 'account_lookup', normalizeLookupId(u.username, 'username')), {
            uid,
            email: u.email,
            identifier: u.username.toLowerCase(),
            identifierType: 'username',
            active: u.status === 'active',
            updatedAt: serverTimestamp(),
          });
        }
        if (u.nisNisn) {
          await setDoc(doc(db, 'account_lookup', normalizeLookupId(u.nisNisn, 'nisn')), {
            uid,
            email: u.email,
            identifier: u.nisNisn,
            identifierType: 'nisn',
            active: u.status === 'active',
            updatedAt: serverTimestamp(),
          });
        }
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fetchClasses(): Promise<ClassGroup[]> {
  try {
    const snap = await getDocs(query(collection(db, 'classes'), orderBy('name', 'asc'), limit(200)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ClassGroup, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'classes');
  }
}

export async function saveClassGroup(
  data: Omit<ClassGroup, 'id' | 'createdAt' | 'updatedAt' | 'createdBy'>,
  uid: string,
  existingId?: string
): Promise<string> {
  const id = existingId || generateSafeId('cls');
  const path = `classes/${id}`;
  try {
    if (existingId) {
      await updateDoc(
        doc(db, 'classes', id),
        stripUndefined({ ...data, updatedAt: serverTimestamp() })
      );
    } else {
      await setDoc(
        doc(db, 'classes', id),
        stripUndefined({
          ...data,
          createdBy: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    }
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteClassGroup(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'classes', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `classes/${id}`);
  }
}

export async function fetchSubjects(): Promise<Subject[]> {
  try {
    const snap = await getDocs(query(collection(db, 'subjects'), orderBy('name', 'asc'), limit(200)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Subject, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'subjects');
  }
}

export async function saveSubject(
  data: Omit<Subject, 'id' | 'createdAt' | 'updatedAt' | 'createdBy'>,
  uid: string,
  existingId?: string
): Promise<string> {
  const id = existingId || generateSafeId('subj');
  const path = `subjects/${id}`;
  try {
    if (existingId) {
      await updateDoc(
        doc(db, 'subjects', id),
        stripUndefined({ ...data, updatedAt: serverTimestamp() })
      );
    } else {
      await setDoc(
        doc(db, 'subjects', id),
        stripUndefined({
          ...data,
          createdBy: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    }
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteSubject(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'subjects', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `subjects/${id}`);
  }
}

export async function fetchAcademicYears(): Promise<AcademicYear[]> {
  try {
    const snap = await getDocs(query(collection(db, 'academic_years'), orderBy('name', 'desc'), limit(50)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AcademicYear, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'academic_years');
  }
}

export async function saveAcademicYear(
  data: Omit<AcademicYear, 'id' | 'createdAt' | 'updatedAt' | 'createdBy'>,
  uid: string,
  existingId?: string
): Promise<string> {
  const id = existingId || generateSafeId('ay');
  try {
    if (existingId) {
      await updateDoc(doc(db, 'academic_years', id), stripUndefined({ ...data, updatedAt: serverTimestamp() }));
    } else {
      await setDoc(
        doc(db, 'academic_years', id),
        stripUndefined({ ...data, createdBy: uid, createdAt: serverTimestamp(), updatedAt: serverTimestamp() })
      );
    }
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `academic_years/${id}`);
  }
}

// ============================================================================
// Question Banks & Questions
// ============================================================================
export async function fetchQuestionBanks(): Promise<QuestionBank[]> {
  try {
    const snap = await getDocs(query(collection(db, 'question_banks'), orderBy('createdAt', 'desc'), limit(100)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<QuestionBank, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'question_banks');
  }
}

export async function saveQuestionBank(
  data: Omit<QuestionBank, 'id' | 'createdAt' | 'updatedAt' | 'createdBy'>,
  uid: string,
  existingId?: string
): Promise<string> {
  const id = existingId || generateSafeId('bank');
  try {
    if (existingId) {
      await updateDoc(doc(db, 'question_banks', id), stripUndefined({ ...data, updatedAt: serverTimestamp() }));
    } else {
      await setDoc(
        doc(db, 'question_banks', id),
        stripUndefined({
          ...data,
          ownerId: uid,
          createdBy: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    }
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `question_banks/${id}`);
  }
}

export async function fetchQuestions(options?: {
  bankId?: string;
  subjectId?: string;
  limitCount?: number;
}): Promise<QuestionItem[]> {
  const hasFilter = Boolean(options?.bankId || options?.subjectId);
  try {
    const constraints = [];
    if (options?.bankId) {
      constraints.push(where('bankId', '==', options.bankId));
    } else if (options?.subjectId) {
      constraints.push(where('subjectId', '==', options.subjectId));
    } else {
      constraints.push(orderBy('createdAt', 'desc'));
    }
    constraints.push(limit(options?.limitCount ?? 200));

    const snap = await getDocs(query(collection(db, 'questions'), ...constraints));
    const items = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<QuestionItem, 'id'>) }));
    if (hasFilter) {
      items.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
    }
    return items;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'questions');
  }
}

export async function saveQuestion(
  data: Omit<QuestionItem, 'id' | 'createdAt' | 'updatedAt' | 'createdBy' | 'ownerId'>,
  uid: string,
  existingId?: string
): Promise<string> {
  const id = existingId || generateSafeId('q');
  try {
    const payload = stripUndefined({
      ...data,
      tags: (data.tags ?? []).slice(0, 10),
      prompt: data.prompt.slice(0, 20000),
      stimulus: data.stimulus ? data.stimulus.slice(0, 25000) : undefined,
      explanation: data.explanation ? data.explanation.slice(0, 15000) : undefined,
      updatedAt: serverTimestamp(),
    });
    if (existingId) {
      await updateDoc(doc(db, 'questions', id), payload);
    } else {
      await setDoc(doc(db, 'questions', id), {
        ...payload,
        ownerId: uid,
        createdBy: uid,
        createdAt: serverTimestamp(),
      });
    }
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `questions/${id}`);
  }
}

export async function batchCreateQuestions(
  items: Omit<QuestionItem, 'id' | 'createdAt' | 'updatedAt' | 'createdBy' | 'ownerId'>[],
  uid: string
): Promise<number> {
  let count = 0;
  const chunkSize = 400;
  try {
    for (let i = 0; i < items.length; i += chunkSize) {
      const chunk = items.slice(i, i + chunkSize);
      const batch = writeBatch(db);
      for (const item of chunk) {
        const id = generateSafeId('q');
        const payload = stripUndefined({
          ...item,
          tags: (item.tags ?? []).slice(0, 10),
          prompt: item.prompt.slice(0, 20000),
          stimulus: item.stimulus ? item.stimulus.slice(0, 25000) : undefined,
          explanation: item.explanation ? item.explanation.slice(0, 15000) : undefined,
          ownerId: uid,
          createdBy: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(db, 'questions', id), payload);
        count++;
      }
      await batch.commit();
    }
    return count;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'questions');
  }
}

export async function deleteQuestion(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'questions', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `questions/${id}`);
  }
}

// ============================================================================
// Exams, Papers, Secrets, Practice Solutions
// ============================================================================
export async function fetchExams(isStaffUser: boolean): Promise<ExamConfig[]> {
  try {
    const q = isStaffUser
      ? query(collection(db, 'exams'), orderBy('createdAt', 'desc'), limit(100))
      : query(
          collection(db, 'exams'),
          where('status', 'in', ['published', 'ongoing', 'completed']),
          limit(100)
        );
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ExamConfig, 'id'>) }));
    if (!isStaffUser) {
      items.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
    }
    return items;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'exams');
  }
}

export async function fetchExamSecret(examId: string): Promise<ExamSecret | null> {
  try {
    const snap = await getDoc(doc(db, 'exam_secrets', examId));
    return snap.exists() ? (snap.data() as ExamSecret) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `exam_secrets/${examId}`);
  }
}

export async function deleteExamCascade(examId: string): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'exams', examId));
    batch.delete(doc(db, 'exam_papers', examId));
    batch.delete(doc(db, 'exam_secrets', examId));
    batch.delete(doc(db, 'practice_solutions', examId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `exams/${examId}`);
  }
}

// ============================================================================
// Dashboard Aggregations (Quota-Friendly Server Counts)
// ============================================================================
export async function fetchDashboardCounts(): Promise<{
  totalPeserta: number;
  totalGuru: number;
  totalClasses: number;
  totalExams: number;
  ongoingExams: number;
  completedExams: number;
}> {
  try {
    const [pesertaSnap, guruSnap, classSnap, examSnap, ongoingSnap, completedSnap] = await Promise.all([
      getCountFromServer(query(collection(db, 'users'), where('role', '==', 'peserta'))),
      getCountFromServer(query(collection(db, 'users'), where('role', '==', 'guru'))),
      getCountFromServer(collection(db, 'classes')),
      getCountFromServer(collection(db, 'exams')),
      getCountFromServer(query(collection(db, 'exams'), where('status', '==', 'ongoing'))),
      getCountFromServer(query(collection(db, 'exams'), where('status', '==', 'completed'))),
    ]);

    return {
      totalPeserta: pesertaSnap.data().count,
      totalGuru: guruSnap.data().count,
      totalClasses: classSnap.data().count,
      totalExams: examSnap.data().count,
      ongoingExams: ongoingSnap.data().count,
      completedExams: completedSnap.data().count,
    };
  } catch (error) {
    console.warn('Count fallback:', error);
    return {
      totalPeserta: 0,
      totalGuru: 0,
      totalClasses: 0,
      totalExams: 0,
      ongoingExams: 0,
      completedExams: 0,
    };
  }
}

// ============================================================================
// Announcements, Notifications, Sessions, Results, Incidents
// ============================================================================
export async function fetchAnnouncements(isStaffUser: boolean): Promise<AnnouncementItem[]> {
  try {
    const q = isStaffUser
      ? query(collection(db, 'announcements'), orderBy('createdAt', 'desc'), limit(50))
      : query(
          collection(db, 'announcements'),
          where('targetRole', 'in', ['all', 'peserta']),
          limit(30)
        );
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AnnouncementItem, 'id'>) }));
    if (!isStaffUser) {
      items.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
    }
    return items;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'announcements');
  }
}

export async function createNotificationBroadcast(payload: {
  recipientId: string;
  targetRole: NotificationItem['targetRole'];
  type: NotificationItem['type'];
  title: string;
  message: string;
  examId?: string;
  createdBy: string;
}): Promise<void> {
  const id = generateSafeId('notif');
  try {
    await setDoc(
      doc(db, 'notifications', id),
      stripUndefined({
        ...payload,
        isRead: false,
        createdAt: serverTimestamp(),
      })
    );
  } catch (error) {
    console.warn('Notification error:', error);
  }
}

export async function fetchExamSessions(examId?: string): Promise<ExamSession[]> {
  try {
    const constraints = [];
    if (examId) {
      constraints.push(where('examId', '==', examId));
    } else {
      constraints.push(orderBy('updatedAt', 'desc'));
    }
    constraints.push(limit(200));
    const snap = await getDocs(query(collection(db, 'exam_sessions'), ...constraints));
    const items = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ExamSession, 'id'>) }));
    if (examId) {
      items.sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt));
    }
    return items;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'exam_sessions');
  }
}

export async function fetchExamResults(options?: {
  examId?: string;
  userId?: string;
  publishedOnly?: boolean;
}): Promise<ExamResult[]> {
  try {
    const constraints = [];
    if (options?.examId) constraints.push(where('examId', '==', options.examId));
    if (options?.userId) constraints.push(where('userId', '==', options.userId));
    if (options?.publishedOnly) constraints.push(where('published', '==', true));
    constraints.push(limit(200));
    const snap = await getDocs(query(collection(db, 'exam_results'), ...constraints));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ExamResult, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'exam_results');
  }
}

export async function fetchIncidents(examId?: string): Promise<ProctorIncidentItem[]> {
  try {
    const constraints = [];
    if (examId) {
      constraints.push(where('examId', '==', examId));
    } else {
      constraints.push(orderBy('createdAt', 'desc'));
    }
    constraints.push(limit(100));
    const snap = await getDocs(query(collection(db, 'proctor_incidents'), ...constraints));
    const items = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ProctorIncidentItem, 'id'>) }));
    if (examId) {
      items.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
    }
    return items;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'proctor_incidents');
  }
}
