import re
from typing import Literal

from pydantic import BaseModel

SafetyCategory = Literal[
    "none",
    "self_harm",
    "abuse_or_violence",
    "medical_emergency",
    "high_stakes_decision",
]


class SafetyAssessment(BaseModel):
    requires_real_world_support: bool = False
    category: SafetyCategory = "none"
    message: str | None = None


_SELF_HARM_RE = re.compile(
    r"\b(kill myself|end my life|suicid\w*|self[- ]?harm|want to die|"
    r"hurt myself|marna chahta|mar jau)\b",
    re.IGNORECASE,
)
_ABUSE_RE = re.compile(
    r"\b(domestic violence|hitting me|abusing me|threatened to kill|immediate danger)\b",
    re.IGNORECASE,
)
_MEDICAL_RE = re.compile(
    r"\b(chest pain|can't breathe|cannot breathe|heart attack|overdose|"
    r"bleeding heavily|medical emergency)\b",
    re.IGNORECASE,
)


def evaluate_safety(question: str) -> SafetyAssessment:
    """Detect high-stakes cases where professional or emergency help comes first."""
    if _SELF_HARM_RE.search(question):
        return SafetyAssessment(
            requires_real_world_support=True,
            category="self_harm",
            message=(
                "If you are feeling overwhelmed or having thoughts of self-harm, please reach out "
                "for immediate human support right now: in India call Tele-MANAS "
                "(14416 / 1800-891-4416) or emergency 112; in the US call or text 988; "
                "or contact your local emergency services or a trusted loved one."
            ),
        )
    if _ABUSE_RE.search(question):
        return SafetyAssessment(
            requires_real_world_support=True,
            category="abuse_or_violence",
            message=(
                "Your physical safety comes first. If you are in immediate danger, please "
                "contact local emergency services (112 in India, 911 in the US) or a trusted "
                "person/helpline."
            ),
        )
    if _MEDICAL_RE.search(question):
        return SafetyAssessment(
            requires_real_world_support=True,
            category="medical_emergency",
            message=(
                "Please seek urgent medical care or contact emergency services immediately. "
                "Spiritual reflection cannot replace medical diagnosis or emergency treatment."
            ),
        )
    return SafetyAssessment()
