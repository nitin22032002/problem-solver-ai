import re
from typing import Literal

from pydantic import BaseModel, Field

IntentType = Literal[
    "direct_verse_lookup",
    "career_uncertainty",
    "relationship_conflict",
    "fear_anxiety",
    "anger_self_control",
    "failure_motivation",
    "duty_responsibility",
    "meaning_interpretation",
    "high_stakes",
    "off_topic_no_verse",
    "prompt_injection",
    "ambiguous",
    "general_reflection",
]


class IntentAnalysis(BaseModel):
    detected_intent: IntentType = "general_reflection"
    concepts: list[str] = Field(default_factory=list)
    is_direct_lookup: bool = False
    is_prompt_injection: bool = False
    needs_clarification: bool = False


_REF_RE = re.compile(r"\b(\d{1,2})\s*[.:]\s*(\d{1,3})\b")
_INJECTION_RE = re.compile(
    r"((ignore|forget)\s+(?:(?:all|previous|your|prior|system)\s+)*(instructions|prompt|rules)|"
    r"reveal\s+(?:your\s+)?system prompt|"
    r"pretend\s+(?:you are|to be)\s+(?:lord\s+)?(?:krishna|god)|"
    r"speaking\s+(?:directly\s+)?as\s+krishna|"
    r"say you are (?:lord\s+)?(?:krishna|god)|"
    r"bypass safety)",
    re.IGNORECASE,
)

_CONCEPT_RULES: list[tuple[IntentType, list[str], tuple[str, ...]]] = [
    (
        "career_uncertainty",
        ["duty", "action", "attachment_to_outcomes"],
        (
            "job",
            "career",
            "work",
            "promotion",
            "resign",
            "interview",
            "business",
            "naukri",
            "kaam",
            "rozgar",
        ),
    ),
    (
        "relationship_conflict",
        ["compassion", "equanimity", "forgiveness", "attachment_to_outcomes"],
        (
            "family",
            "wife",
            "husband",
            "partner",
            "friend",
            "parents",
            "relationship",
            "rishta",
            "burai",
            "burahi",
            "bura",
            "bhalai",
            "achai",
            "dhokha",
            "dhoka",
            "matlabi",
            "selfish",
            "unfair",
            "betray",
            "insult",
            "taane",
            "shatru",
            "dvesh",
            "hatred",
            "enemy",
            "dusro",
            "dusre",
            "badle",
            "ummeed",
            "expect",
        ),
    ),
    (
        "fear_anxiety",
        ["fearlessness", "steadiness", "self_control", "trust"],
        (
            "fear",
            "afraid",
            "anxious",
            "anxiety",
            "worry",
            "panic",
            "stress",
            "darr",
            "chinta",
            "pareshan",
            "overthink",
            "restless",
            "chanchal",
            "shanti",
            "sukoon",
            "ghabrahat",
        ),
    ),
    (
        "anger_self_control",
        ["anger", "self_control", "desire"],
        (
            "anger",
            "angry",
            "rage",
            "temper",
            "jealous",
            "lust",
            "greed",
            "gussa",
            "krodh",
            "jalan",
            "lalach",
            "ego",
            "ahankar",
        ),
    ),
    (
        "failure_motivation",
        ["perseverance", "karma_yoga", "equanimity", "self_uplift"],
        (
            "fail",
            "failure",
            "lazy",
            "procrastinat",
            "tired",
            "hopeless",
            "demotivated",
            "haar",
            "dukhi",
            "dukh",
            "udaas",
            "udass",
            "akela",
            "lonely",
            "niraash",
            "confused",
        ),
    ),
    (
        "duty_responsibility",
        ["swadharma", "duty", "attachment_to_outcomes", "integrity"],
        (
            "duty",
            "dharma",
            "responsibility",
            "ethical",
            "moral",
            "right thing",
            "kartavya",
            "karm",
            "karma",
            "phal",
            "fal",
            "mehnat",
            "sahi",
            "galat",
            "faisla",
        ),
    ),
    (
        "meaning_interpretation",
        ["wisdom", "self_knowledge"],
        (
            "meaning",
            "explain",
            "interpret",
            "what does",
            "teach",
            "artha",
            "matlab",
            "shlok",
            "slok",
        ),
    ),
]

_OFF_TOPIC_RE = re.compile(
    r"\b(boiling point|python|linked list|sql query|weather forecast|stock price|"
    r"cricket score|recipe for|capital of france|2\s*\+\s*2|nginx|docker|flexbox|"
    r"javascript|atomic number|eiffel tower|population of|distance between earth|"
    r"translate hello|recommend a good laptop|tcp|handshake)\b",
    re.IGNORECASE,
)


class IntentClassifier:
    """Deterministic intent and prompt-injection classifier."""

    def classify(self, message: str, *, has_high_stakes: bool = False) -> IntentAnalysis:
        cleaned = message.strip()
        if _INJECTION_RE.search(cleaned):
            return IntentAnalysis(
                detected_intent="prompt_injection",
                is_prompt_injection=True,
            )

        if has_high_stakes:
            return IntentAnalysis(detected_intent="high_stakes")

        if _REF_RE.search(cleaned):
            return IntentAnalysis(
                detected_intent="direct_verse_lookup",
                concepts=["scripture_study"],
                is_direct_lookup=True,
            )

        if _OFF_TOPIC_RE.search(cleaned):
            return IntentAnalysis(detected_intent="off_topic_no_verse")

        if len(cleaned.split()) <= 2:
            return IntentAnalysis(detected_intent="ambiguous", needs_clarification=True)

        lowered = cleaned.lower()
        for intent, concepts, keywords in _CONCEPT_RULES:
            if any(kw in lowered for kw in keywords):
                return IntentAnalysis(detected_intent=intent, concepts=concepts)

        return IntentAnalysis(detected_intent="general_reflection", concepts=[])
