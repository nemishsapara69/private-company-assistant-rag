import json

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.core.security import get_password_hash
from app.db.base import Base
from app.db.session import engine
from app.models import Document, DocumentChunk, User
from app.services.document_processing import chunk_text
from app.services.vector_indexing import index_document_chunks


DEMO_USERS = [
    {"username": "alice", "password": "alice123", "role": "employee", "department": "general"},
    {"username": "bob", "password": "bob123", "role": "manager", "department": "operations"},
    {"username": "hr_admin", "password": "hr123", "role": "hr", "department": "hr"},
    {"username": "it_admin", "password": "it123", "role": "it", "department": "it"},
    {"username": "super_admin", "password": "admin123", "role": "admin", "department": "admin"},
]


DEMO_KNOWLEDGE_BASE = [
    {
        "title": "Company Employee Handbook 2026",
        "department": "general",
        "doc_type": "policy",
        "sensitivity": "internal",
        "owner": "People Operations",
        "allowed_roles": ["employee", "manager", "hr", "it", "admin"],
        "source_path": "seed://company-handbook/employee-handbook-2026",
        "text": """
        Company Employee Handbook 2026.
        All employees must follow the code of conduct, protect company information, and treat colleagues with respect.
        Standard office hours are 9:30 AM to 6:30 PM, Monday through Friday, with flexible timing available when approved by the reporting manager.
        Employees should update attendance daily and inform their manager before taking leave or working remotely.
        Company assets such as laptops, access cards, and software accounts must be used only for business purposes.
        Confidential company information must not be shared outside approved systems.
        Policy exceptions require written approval from the reporting manager and HR.
        """,
    },
    {
        "title": "Leave and Attendance Policy 2026",
        "department": "hr",
        "doc_type": "policy",
        "sensitivity": "internal",
        "owner": "HR Department",
        "allowed_roles": ["employee", "manager", "hr", "admin"],
        "source_path": "seed://company-handbook/leave-attendance-2026",
        "text": """
        Leave and Attendance Policy 2026.
        Employees receive 18 paid leave days per calendar year and 6 sick leave days per calendar year.
        Planned leave should be applied at least 5 working days in advance through the HR portal.
        Emergency leave should be reported to the manager as soon as possible and regularized in the HR portal within 2 working days.
        A medical certificate is required when sick leave is longer than 2 consecutive working days.
        Managers approve team leave requests based on project coverage and business continuity.
        HR can override or correct attendance records after reviewing manager comments and employee evidence.
        Unapproved absence for more than 3 working days may trigger an HR review.
        """,
    },
    {
        "title": "IT Security and Access Policy 2026",
        "department": "it",
        "doc_type": "security",
        "sensitivity": "restricted",
        "owner": "IT Security",
        "allowed_roles": ["it", "admin"],
        "source_path": "seed://company-handbook/it-security-access-2026",
        "text": """
        IT Security and Access Policy 2026.
        Company passwords must be at least 12 characters and include uppercase, lowercase, number, and special character combinations.
        Multi-factor authentication is mandatory for email, VPN, source control, finance, HR, and admin systems.
        VPN access is approved by IT only after manager confirmation and device compliance checks.
        Lost laptops, suspicious emails, and suspected credential leaks must be reported to IT Security within 1 hour.
        Production system access is granted through a ticket, requires manager approval, and is reviewed every 30 days.
        Employees must not install unapproved software or disable endpoint protection.
        """,
    },
    {
        "title": "Manager Approval Playbook 2026",
        "department": "management",
        "doc_type": "playbook",
        "sensitivity": "internal",
        "owner": "Operations Leadership",
        "allowed_roles": ["manager", "hr", "admin"],
        "source_path": "seed://company-handbook/manager-approval-playbook-2026",
        "text": """
        Manager Approval Playbook 2026.
        Managers should review leave requests within 2 working days and check team coverage before approval.
        A manager should escalate requests to HR when leave conflicts with critical delivery, when absence exceeds 10 working days, or when documentation is incomplete.
        Managers must document performance feedback monthly and share clear action items with employees.
        For policy exceptions, managers add business justification and HR makes the final compliance decision.
        Manager approvals must be fair, consistent, and based on documented business needs.
        """,
    },
    {
        "title": "HR Case Handling Guide 2026",
        "department": "hr",
        "doc_type": "procedure",
        "sensitivity": "confidential",
        "owner": "HR Department",
        "allowed_roles": ["hr", "admin"],
        "source_path": "seed://company-handbook/hr-case-handling-2026",
        "text": """
        HR Case Handling Guide 2026.
        HR staff should verify employee identity before discussing confidential cases.
        Medical documents, salary discussions, disciplinary notes, and grievance details are confidential HR records.
        HR must acknowledge employee grievances within 2 working days and assign an owner for investigation.
        Sensitive HR cases should not be summarized for managers unless there is an approved business need.
        HR closes a case only after recording the decision, evidence reviewed, and employee communication.
        """,
    },
]


def init_db() -> None:
    Base.metadata.create_all(bind=engine)



def seed_demo_users(db: Session) -> None:
    existing = db.execute(select(User.id)).first()
    if existing:
        return

    for user in DEMO_USERS:
        db.add(
            User(
                username=user["username"],
                password_hash=get_password_hash(user["password"]),
                role=user["role"],
                department=user["department"],
            )
        )

    db.commit()


def seed_demo_knowledge(db: Session) -> None:
    for item in DEMO_KNOWLEDGE_BASE:
        document = db.execute(
            select(Document).where(Document.source_path == item["source_path"])
        ).scalar_one_or_none()

        if document is None:
            document = Document(
                title=item["title"],
                department=item["department"],
                doc_type=item["doc_type"],
                sensitivity=item["sensitivity"],
                owner=item["owner"],
                allowed_roles=",".join(item["allowed_roles"]),
                source_path=item["source_path"],
            )
            db.add(document)
            db.commit()
            db.refresh(document)
        else:
            document.title = item["title"]
            document.department = item["department"]
            document.doc_type = item["doc_type"]
            document.sensitivity = item["sensitivity"]
            document.owner = item["owner"]
            document.allowed_roles = ",".join(item["allowed_roles"])
            existing_chunks = db.execute(
                select(DocumentChunk.id).where(DocumentChunk.document_id == document.id)
            ).first()
            if existing_chunks:
                db.commit()
                chunk_rows = db.execute(
                    select(DocumentChunk)
                    .where(DocumentChunk.document_id == document.id)
                    .order_by(DocumentChunk.chunk_index.asc())
                ).scalars().all()
                try:
                    index_document_chunks(document, chunk_rows, item["allowed_roles"])
                except Exception:
                    pass
                continue
            db.execute(delete(DocumentChunk).where(DocumentChunk.document_id == document.id))
            db.commit()

        chunk_rows: list[DocumentChunk] = []
        metadata = {
            "title": item["title"],
            "department": item["department"],
            "doc_type": item["doc_type"],
            "sensitivity": item["sensitivity"],
            "owner": item["owner"],
        }
        for index, content in enumerate(chunk_text(item["text"], chunk_size=900, overlap=120)):
            chunk = DocumentChunk(
                document_id=document.id,
                chunk_index=index,
                content=content,
                source_page="Seed",
                metadata_json=json.dumps(metadata),
            )
            db.add(chunk)
            chunk_rows.append(chunk)

        db.commit()
        for chunk in chunk_rows:
            db.refresh(chunk)

        try:
            index_document_chunks(document, chunk_rows, item["allowed_roles"])
        except Exception:
            # Keyword retrieval still works if the local embedding store is unavailable.
            pass
