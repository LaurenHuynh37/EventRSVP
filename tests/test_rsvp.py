import rsvp
from rsvp import DECLINED, GOING, MAYBE, PENDING, WAITLISTED, intentOf, seatsTaken, settle


# Builders: `at` is the moment the guest replied, which decides waitlist order.
def guest(guestId, status=PENDING, at=None):
    return {"id": guestId, "status": status, "respondedAt": at}


def statuses(attendees):
    return {a["id"]: a["status"] for a in attendees}


# ---------- intentOf ----------


def test_intent_of_going_and_waitlisted_are_both_yes():
    assert intentOf(GOING) == "yes"
    assert intentOf(WAITLISTED) == "yes"


def test_intent_of_the_other_statuses():
    assert intentOf(DECLINED) == "no"
    assert intentOf(MAYBE) == "maybe"
    assert intentOf(PENDING) == "pending"


def test_requestable_words_exclude_the_servers_own_words():
    assert rsvp.REQUESTABLE == {"yes", "no", "maybe"}


# ---------- seatsTaken ----------


def test_only_going_guests_take_a_seat():
    attendees = [guest("a", GOING, 1), guest("b", WAITLISTED, 2), guest("c", MAYBE, 3), guest("d")]
    assert seatsTaken(attendees) == 1


# ---------- settle: the agreed walkthrough ----------


def test_walkthrough_two_seats_three_yeses_then_one_drops():
    attendees = [guest("alice", WAITLISTED, 1), guest("bob", WAITLISTED, 2), guest("carol", WAITLISTED, 3)]
    attendees = settle(2, attendees)
    assert statuses(attendees) == {"alice": GOING, "bob": GOING, "carol": WAITLISTED}

    attendees[1]["status"] = DECLINED  # bob says no
    attendees = settle(2, attendees)
    assert statuses(attendees) == {"alice": GOING, "bob": DECLINED, "carol": GOING}


# ---------- settle: rules ----------


def test_waitlist_is_first_come_first_served_by_response_time_not_list_order():
    attendees = [guest("late", WAITLISTED, 9), guest("early", WAITLISTED, 1)]
    assert statuses(settle(1, attendees)) == {"early": GOING, "late": WAITLISTED}


def test_maybe_never_takes_a_seat_and_is_never_waitlisted():
    attendees = [guest("a", MAYBE, 1), guest("b", WAITLISTED, 2)]
    assert statuses(settle(1, attendees)) == {"a": MAYBE, "b": GOING}


def test_pending_and_declined_rows_are_left_alone():
    attendees = [guest("a"), guest("b", DECLINED, 1), guest("c", WAITLISTED, 2)]
    assert statuses(settle(1, attendees)) == {"a": PENDING, "b": DECLINED, "c": GOING}


def test_a_maybe_guest_who_switches_to_yes_joins_the_back_of_the_queue():
    attendees = [guest("a", GOING, 1), guest("b", WAITLISTED, 2), guest("m", WAITLISTED, 3)]
    assert statuses(settle(1, attendees)) == {"a": GOING, "b": WAITLISTED, "m": WAITLISTED}


def test_raising_capacity_promotes_several_waitlisted_guests_at_once():
    attendees = [guest("a", GOING, 1), guest("b", GOING, 2), guest("c", WAITLISTED, 3), guest("d", WAITLISTED, 4)]
    assert statuses(settle(4, attendees)) == {"a": GOING, "b": GOING, "c": GOING, "d": GOING}


def test_lowering_capacity_bumps_the_latest_guests_back_to_the_waitlist():
    attendees = [guest("a", GOING, 1), guest("b", GOING, 2), guest("c", GOING, 3)]
    assert statuses(settle(1, attendees)) == {"a": GOING, "b": WAITLISTED, "c": WAITLISTED}


def test_no_capacity_means_everyone_who_said_yes_is_going():
    attendees = [guest("a", WAITLISTED, 1), guest("b", WAITLISTED, 2), guest("c", WAITLISTED, 3)]
    assert statuses(settle(None, attendees)) == {"a": GOING, "b": GOING, "c": GOING}


def test_settle_keeps_the_input_order_of_the_list():
    attendees = [guest("late", WAITLISTED, 9), guest("early", WAITLISTED, 1)]
    assert [a["id"] for a in settle(1, attendees)] == ["late", "early"]


def test_settle_is_idempotent():
    attendees = [guest("a", WAITLISTED, 1), guest("b", WAITLISTED, 2), guest("c", WAITLISTED, 3)]
    once = settle(2, attendees)
    assert settle(2, once) == once


def test_settle_does_not_mutate_its_input():
    attendees = [guest("a", WAITLISTED, 1), guest("b", WAITLISTED, 2)]
    settle(1, attendees)
    assert statuses(attendees) == {"a": WAITLISTED, "b": WAITLISTED}


def test_ties_in_response_time_are_broken_by_id_so_the_answer_is_stable():
    attendees = [guest("b", WAITLISTED, 1), guest("a", WAITLISTED, 1)]
    assert statuses(settle(1, attendees)) == {"a": GOING, "b": WAITLISTED}


# ---------- countByStatus ----------


def test_count_by_status_counts_every_status_and_includes_zeros():
    attendees = [guest("a", GOING, 1), guest("b", GOING, 2), guest("c", WAITLISTED, 3), guest("d", MAYBE, 4), guest("e")]
    assert rsvp.countByStatus(attendees) == {"going": 2, "waitlisted": 1, "maybe": 1, "declined": 0, "pending": 1}


def test_count_by_status_of_nobody_is_all_zeros():
    assert rsvp.countByStatus([]) == {"going": 0, "waitlisted": 0, "maybe": 0, "declined": 0, "pending": 0}
