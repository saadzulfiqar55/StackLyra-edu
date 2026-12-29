---
description: Mandatory rule to keep docs/SOFTWARE_ENGINEERING_SPEC.md synchronized on every change or update in StackLyra Edu.
---

# Living Software Engineering Documentation Rule

`docs/SOFTWARE_ENGINEERING_SPEC.md` is the canonical Software Requirements Specification (SRS) and Software Design Description (SDD) for **StackLyra Edu**.

## Mandatory Update Policy
Whenever you implement any meaningful code change, feature addition, refactor, bug fix, or version bump in this repository, you **must** update `docs/SOFTWARE_ENGINEERING_SPEC.md` in the same task before finishing:

1. **Database / Migrations (`drizzle/*.sql`, `src/db/schema/*.ts`)**:
   - Update the table count, schema inventory, Data Dictionary (Section 8.1), relevant Mermaid ERD (Section 8.2), and Migration Registry table (Section 8.3).
2. **API Routes (`src/app/api/**/route.ts`) or Pages (`src/app/**/page.tsx`)**:
   - Update endpoint/page counts and the Route Namespace Summary (Section 10.2 / 10.3).
3. **Modules, Services, or Business Workflows (`src/modules/**`, `src/core/**`)**:
   - Update Functional Requirements (Section 2.2), Module Table (Section 6.1), UML Class Diagrams (Section 7), and relevant Sequence/State/DFD diagrams (Section 9).
4. **RBAC, Auth, or Security Controls (`src/core/auth/**`, RLS policies, rate limits)**:
   - Update the RBAC Matrix (Section 6.3), Non-Functional Requirements (Section 3), and STRIDE Threat Model (Section 11).
5. **UI Design System or Dependencies (`package.json`, `src/components/ui/**`, `src/app/globals.css`)**:
   - Update the Technology Matrix (Section 4.1) and UI Design System Specification (Section 6.2).
6. **Version Bump or Release**:
   - Update the header metadata table (`Current Version`, `Last Synchronized`) and append a dated row to the **Document Revision History** (Section 12.3).

## Quality Guardrails
- Keep every table name, endpoint count, permission key, and technology version 100% grounded in the actual codebase — never invent unimplemented features.
- Keep all Mermaid diagrams strictly valid (quote labels containing parentheses/brackets, avoid HTML tags inside diagram labels).
