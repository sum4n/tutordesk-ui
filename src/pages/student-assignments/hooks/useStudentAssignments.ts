import { useEffect, useState, useCallback } from "react"
import { useAuth } from "@/context/useAuth"
import type { Assignment, Submission } from "@/types"
import { api } from "@/lib/api"

export interface StudentAssignment extends Assignment {
  submission?: Submission
  subjectName: string
  className: string
  batchName: string | null
}

export function useStudentAssignments() {
  const { user } = useAuth()
  const [assignments, setAssignments] = useState<StudentAssignment[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const fetchAssignments = useCallback(async () => {
    if (!user?.classId) {
      setAssignments([])
      setLoading(false)
      return
    }

    try {
      setLoading(true)
      // Fetch all data
      const [
        assignmentsRes,
        subjectsRes,
        classesRes,
        batchesRes,
        submissionsRes,
      ] = await Promise.all([
        api.get("/assignments"),
        api.get("/subjects"),
        api.get("/classes"),
        api.get("/batches"),
        api.get(`/submissions?studentId=${user.id}`),
      ])

      const [
        assignmentsData,
        subjectsData,
        classesData,
        batchesData,
        submissionsData,
      ] = await Promise.all([
        assignmentsRes.json(),
        subjectsRes.json(),
        classesRes.json(),
        batchesRes.json(),
        submissionsRes.json(),
      ])

      // Enrich with related data and submission status
      // The backend's GET /assignments already scopes by the caller's
      // classId and batchId, read fresh from the DB on every request.
      // The old client-side filter compared against localStorage's
      // cached copy of the user, written at login — stale the moment
      // the teacher reassigns a student or recreates a batch. A client
      // filter that can only remove rows the server deemed visible
      // is a bug waiting to happen.
      const enriched: StudentAssignment[] = assignmentsData.map(
        (assignment: Assignment) => {
          const subject = subjectsData.find(
            (s: any) => s.id === assignment.subjectId
          )
          const assignmentClass = classesData.find(
            (c: any) => c.id === assignment.classId
          )
          const assignmentBatch = batchesData.find(
            (b: any) => b.id === assignment.batchId
          )
          const submission = submissionsData.find(
            (s: Submission) => s.assignmentId === assignment.id
          )

          return {
            ...assignment,
            submission,
            subjectName: subject?.name || "Unknown",
            className: assignmentClass?.name || "Unknown",
            batchName: assignmentBatch?.name || null,
          }
        }
      )

      setAssignments(enriched)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : "An error occurred")
    } finally {
      setLoading(false)
    }
  }, [user])

  const submitAssignment = useCallback(
    async (assignmentId: string, studentPdfUrl: string) => {
      if (!user?.id || user.role !== "student") {
        throw new Error("Only students can submit assignments")
      }

      // Resubmission creates a NEW submission row, not a PATCH.
      // POST /submissions is the only write path for students;
      // PATCH /submissions/:id is teacher-only. A new row keeps the
      // RETURNED attempt in history — the reason there is no
      // @@unique([assignmentId, studentId]) on the schema.
      //
      // createSubmissionSchema is a strictObject accepting exactly
      // { assignmentId, studentPdfUrl }. status, submittedAt, grade,
      // feedback, teacherPdfUrl, gradedAt and studentId are all
      // server-owned; sending any of them is a 400.
      await api.post("/submissions", {
        assignmentId,
        studentPdfUrl,
      })

      await fetchAssignments()
    },
    [user, fetchAssignments]
  )

  useEffect(() => {
    fetchAssignments()
  }, [fetchAssignments])

  return {
    assignments,
    loading,
    error,
    refresh: fetchAssignments,
    submitAssignment,
  }
}
