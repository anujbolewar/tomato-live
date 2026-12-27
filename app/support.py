from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.pipeline import make_pipeline
from sklearn.svm import LinearSVC

from .tracking import snapshot

examples = {
    "location": [
        "where is my order",
        "track my food",
        "where is the rider",
        "what is my status",
        "when will it arrive",
        "show delivery ETA",
    ],
    "delay": [
        "why is it late",
        "what is causing the delay",
        "why am I waiting",
        "why is my food taking so long",
        "delayed delivery",
        "what is the hold up",
    ],
}
model = make_pipeline(
    TfidfVectorizer(analyzer="char_wb", ngram_range=(2, 4)), LinearSVC(random_state=0)
)
model.fit(
    [s for group in examples.values() for s in group],
    [k for k, v in examples.items() for _ in v],
)


def classify_delay(o):
    status = o["status"]
    if status in ("DELIVERED", "CANCELLED"):
        return "CLOSED"
    if not o["paid"]:
        return "PAYMENT_PENDING"
    if status == "PLACED":
        return "RESTAURANT_CONFIRMATION"
    if status == "ACCEPTED":
        return "PREPARATION"
    if not o["rider_id"]:
        return "WAITING_FOR_RIDER"
    if not o["rider_location"]["online"]:
        return "STALE_LOCATION"
    return "PICKUP_PENDING" if status == "READY" else "IN_TRANSIT"


async def ask(c, oid, question, user, fail):
    intent = str(model.predict([question])[0])
    o = await snapshot(c, oid, user, fail)
    reason = classify_delay(o)
    answer = f"Order {oid} is {o['status']}."
    if intent == "delay":
        answer += f" Current stage: {reason.lower().replace('_', ' ')} ({o['stage_seconds']} seconds since last change). No confirmed cause or promised arrival time is recorded."
    elif o["rider_location"]:
        p = o["rider_location"]
        answer += f" Last rider position: {p['lat']}, {p['lng']} at {p['seen']}."
    elif reason == "WAITING_FOR_RIDER":
        answer += " Waiting for a rider."
    if o["eta_seconds"] is not None and reason != "CLOSED":
        answer += f" Estimated arrival in {o['eta_seconds']} seconds."
    return dict(
        answer=answer,
        intent=intent,
        delay_reason=reason,
        tools_called=["snapshot", "classify_delay"],
        order=o,
    )
