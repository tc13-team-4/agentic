//! Places one session per need, without a database or a model. The same input
//! always gives the same plan.
use chrono::{DateTime, Duration, Utc};
use serde::Serialize;
use std::collections::HashSet;
use utoipa::ToSchema;
use uuid::Uuid;

/// Starts are tried every 15 minutes from the beginning of declared hours.
const STEP: i64 = 15;
/// How often blocked needs are moved first and the plan is tried again.
const PASSES: usize = 5;

/// A skill of one application that needs an interview.
pub(super) struct Need {
    pub application: Uuid,
    pub person: Uuid,
    pub skill_key: String,
}

/// An interval of one assessor's time, on real dates.
#[derive(Clone, Copy)]
pub(super) struct Hours {
    pub starts_at: DateTime<Utc>,
    pub ends_at: DateTime<Utc>,
}

pub(super) struct Assessor {
    pub id: Uuid,
    pub skills: HashSet<String>,
    /// Declared hours inside the period, earliest first.
    pub hours: Vec<Hours>,
    /// Interviews already booked in the period, confirmed or not.
    pub booked: usize,
}

#[derive(sqlx::FromRow)]
pub(super) struct Booking {
    pub interview_id: Uuid,
    pub assessor_id: Uuid,
    pub person: Uuid,
    pub starts_at: DateTime<Utc>,
    pub ends_at: DateTime<Utc>,
}

/// Why a session cannot take place, from the furthest to the closest to possible.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub(crate) enum Obstacle {
    /// The skill got an interview, or its application left the evaluation.
    NoLongerWaiting,
    /// The assessor, or every assessor, has not declared the skill.
    NotQualified,
    /// Outside the declared hours, or no declared hours fit in the period.
    OutsideHours,
    /// The assessor already has an interview, confirmed or waiting.
    AssessorBooked,
    /// The candidate already has an interview, confirmed or waiting.
    CandidateBooked,
    /// Another session of this plan needs the same assessor or candidate then.
    UsedInPlan,
}

/// `need` and `assessor` are positions in the planner's lists.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(super) struct Session {
    pub need: usize,
    pub assessor: usize,
    pub starts_at: DateTime<Utc>,
}

#[derive(Default)]
pub(super) struct Arrangement {
    pub plan: Vec<Session>,
    /// Needs without a possible session, in order.
    pub blocked: Vec<(usize, Obstacle)>,
}

pub(super) struct Planner {
    pub needs: Vec<Need>,
    /// Ties go to the first one listed.
    pub assessors: Vec<Assessor>,
    pub bookings: Vec<Booking>,
    pub length: Duration,
    /// No session starts before this.
    pub earliest: DateTime<Utc>,
}

impl Planner {
    pub(super) fn qualified(&self, need: usize) -> impl Iterator<Item = usize> {
        let skill = &self.needs[need].skill_key;
        (0..self.assessors.len()).filter(move |a| self.assessors[*a].skills.contains(skill))
    }

    /// The declared hours that contain the whole session.
    pub(super) fn hours(&self, session: &Session) -> Option<Hours> {
        let ends_at = session.starts_at + self.length;
        self.assessors[session.assessor]
            .hours
            .iter()
            .find(|h| h.starts_at <= session.starts_at && ends_at <= h.ends_at)
            .copied()
    }

    /// Checks one session against declared hours, bookings and the rest of the plan.
    pub(super) fn check(&self, session: &Session, plan: &[Session]) -> Result<(), Obstacle> {
        let need = &self.needs[session.need];
        let assessor = &self.assessors[session.assessor];
        let (starts_at, ends_at) = (session.starts_at, session.starts_at + self.length);
        if !assessor.skills.contains(&need.skill_key) {
            return Err(Obstacle::NotQualified);
        }
        if starts_at < self.earliest || self.hours(session).is_none() {
            return Err(Obstacle::OutsideHours);
        }
        let booked = |same: &dyn Fn(&Booking) -> bool| {
            self.bookings
                .iter()
                .any(|b| same(b) && b.starts_at < ends_at && starts_at < b.ends_at)
        };
        if booked(&|b| b.assessor_id == assessor.id) {
            return Err(Obstacle::AssessorBooked);
        }
        if booked(&|b| b.person == need.person) {
            return Err(Obstacle::CandidateBooked);
        }
        let used = plan.iter().any(|s| {
            (s.assessor == session.assessor || self.needs[s.need].person == need.person)
                && s.starts_at < ends_at
                && starts_at < s.starts_at + self.length
        });
        if used {
            return Err(Obstacle::UsedInPlan);
        }
        Ok(())
    }

    /// Interviews of this assessor in the period: booked before, and in this plan.
    pub(super) fn workload(&self, assessor: usize, plan: &[Session]) -> (usize, usize) {
        let planned = plan.iter().filter(|s| s.assessor == assessor).count();
        (self.assessors[assessor].booked, planned)
    }

    /// The assessor's first possible start, or the closest it came to one.
    fn first(&self, need: usize, assessor: usize, plan: &[Session]) -> Result<Session, Obstacle> {
        let mut obstacle = Obstacle::OutsideHours;
        for hours in &self.assessors[assessor].hours {
            let mut starts_at = hours.starts_at;
            while starts_at + self.length <= hours.ends_at {
                let session = Session {
                    need,
                    assessor,
                    starts_at,
                };
                match self.check(&session, plan) {
                    Ok(()) => return Ok(session),
                    Err(e) => obstacle = obstacle.max(e),
                }
                starts_at += Duration::minutes(STEP);
            }
        }
        Err(obstacle)
    }

    /// The least-loaded qualified assessor with a possible start, at the first one.
    fn place(&self, need: usize, plan: &[Session]) -> Result<Session, Obstacle> {
        let mut best: Option<((usize, DateTime<Utc>), Session)> = None;
        let mut obstacle = Obstacle::NotQualified;
        for assessor in self.qualified(need) {
            match self.first(need, assessor, plan) {
                Ok(session) => {
                    let (booked, planned) = self.workload(assessor, plan);
                    let rank = (booked + planned, session.starts_at);
                    if best.is_none_or(|(least, _)| rank < least) {
                        best = Some((rank, session));
                    }
                }
                Err(e) => obstacle = obstacle.max(e),
            }
        }
        best.map(|(_, session)| session).ok_or(obstacle)
    }

    /// The fullest plan found that leaves `kept` as it is. An early choice can take
    /// the only time a later need has, so blocked needs go first in the next pass.
    pub(super) fn arrange(&self, kept: &[Session]) -> Arrangement {
        let covered: HashSet<usize> = kept.iter().map(|s| s.need).collect();
        let mut order: Vec<usize> = (0..self.needs.len())
            .filter(|n| !covered.contains(n))
            .collect();
        let mut best: Option<Arrangement> = None;
        for _ in 0..PASSES {
            let next = self.pass(&order, kept);
            let displaced: Vec<usize> = next
                .blocked
                .iter()
                .filter(|(_, obstacle)| *obstacle == Obstacle::UsedInPlan)
                .map(|(need, _)| *need)
                .collect();
            if best
                .as_ref()
                .is_none_or(|b| next.blocked.len() < b.blocked.len())
            {
                best = Some(next);
            }
            if displaced.is_empty() {
                break;
            }
            order.retain(|n| !displaced.contains(n));
            order.splice(0..0, displaced);
        }
        best.unwrap_or_default()
    }

    fn pass(&self, order: &[usize], kept: &[Session]) -> Arrangement {
        let mut plan = kept.to_vec();
        let mut blocked = Vec::new();
        for &need in order {
            match self.place(need, &plan) {
                Ok(session) => plan.push(session),
                Err(obstacle) => blocked.push((need, obstacle)),
            }
        }
        blocked.sort();
        Arrangement { plan, blocked }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(hour: i64, minute: i64) -> DateTime<Utc> {
        DateTime::from_timestamp(4_000_000_000 / 86_400 * 86_400, 0).unwrap()
            + Duration::minutes(hour * 60 + minute)
    }

    fn need(person: u128, skill: &str) -> Need {
        Need {
            application: Uuid::from_u128(person),
            person: Uuid::from_u128(person),
            skill_key: skill.into(),
        }
    }

    /// Available from `from` to `to` on one day.
    fn assessor(id: u128, skills: &[&str], from: i64, to: i64) -> Assessor {
        Assessor {
            id: Uuid::from_u128(id),
            skills: skills.iter().map(|s| s.to_string()).collect(),
            hours: vec![Hours {
                starts_at: at(from, 0),
                ends_at: at(to, 0),
            }],
            booked: 0,
        }
    }

    fn booking(assessor: u128, person: u128, from: i64, to: i64) -> Booking {
        Booking {
            interview_id: Uuid::nil(),
            assessor_id: Uuid::from_u128(assessor),
            person: Uuid::from_u128(person),
            starts_at: at(from, 0),
            ends_at: at(to, 0),
        }
    }

    fn planner(needs: Vec<Need>, assessors: Vec<Assessor>) -> Planner {
        Planner {
            needs,
            assessors,
            bookings: Vec::new(),
            length: Duration::hours(1),
            earliest: at(0, 0),
        }
    }

    fn placed(plan: &[Session]) -> Vec<(usize, usize, DateTime<Utc>)> {
        let mut list: Vec<_> = plan
            .iter()
            .map(|s| (s.need, s.assessor, s.starts_at))
            .collect();
        list.sort();
        list
    }

    #[test]
    fn sessions_of_one_plan_never_share_an_assessor_or_a_candidate() {
        let needs = || {
            vec![
                need(1, "french"),
                need(1, "sql"),
                need(2, "french"),
                need(2, "sql"),
            ]
        };
        let one = planner(needs(), vec![assessor(10, &["french", "sql"], 9, 13)]);
        let Arrangement { plan, blocked } = one.arrange(&[]);
        assert!(blocked.is_empty());
        let expected: Vec<_> = (0..4).map(|n| (n, 0, at(9 + n as i64, 0))).collect();
        assert_eq!(placed(&plan), expected);

        // With an assessor each, only the shared candidate forces another time.
        let two = planner(
            needs(),
            vec![
                assessor(10, &["french"], 9, 13),
                assessor(11, &["sql"], 9, 13),
            ],
        );
        let Arrangement { plan, blocked } = two.arrange(&[]);
        assert!(blocked.is_empty());
        assert_eq!(
            placed(&plan),
            [
                (0, 0, at(9, 0)),
                (1, 1, at(10, 0)),
                (2, 0, at(10, 0)),
                (3, 1, at(9, 0))
            ]
        );
    }

    #[test]
    fn the_least_loaded_assessor_wins_even_when_another_is_free_earlier() {
        let mut busy = assessor(10, &["french"], 9, 17);
        busy.booked = 1;
        let mut p = planner(
            vec![need(1, "french"), need(2, "french"), need(3, "french")],
            vec![busy, assessor(11, &["french"], 14, 17)],
        );
        // The third session ties at two each, so the earlier start decides.
        let plan = p.arrange(&[]).plan;
        assert_eq!(
            placed(&plan),
            [(0, 1, at(14, 0)), (1, 0, at(9, 0)), (2, 1, at(15, 0))]
        );
        p.bookings.push(booking(11, 9, 14, 17));
        let plan = p.arrange(&[]).plan;
        assert!(plan.iter().all(|s| s.assessor == 0));
    }

    #[test]
    fn an_early_choice_gives_way_to_a_need_with_a_single_option() {
        let mut p = planner(
            vec![need(1, "french"), need(2, "french")],
            vec![assessor(10, &["french"], 9, 11)],
        );
        // Candidate 2 is only free at 09:00, which the first need would take.
        p.bookings.push(booking(99, 2, 10, 11));
        let Arrangement { plan, blocked } = p.arrange(&[]);
        assert!(blocked.is_empty());
        assert_eq!(placed(&plan), [(0, 0, at(10, 0)), (1, 0, at(9, 0))]);
    }

    #[test]
    fn a_blocked_session_names_the_last_obstacle() {
        let french = || vec![need(1, "french"), need(2, "french")];
        let reasons = |p: &Planner| -> Vec<Obstacle> {
            p.arrange(&[]).blocked.into_iter().map(|(_, o)| o).collect()
        };
        let p = planner(french(), vec![assessor(10, &["sql"], 9, 17)]);
        assert_eq!(reasons(&p), [Obstacle::NotQualified; 2]);
        let mut p = planner(french(), vec![assessor(10, &["french"], 9, 10)]);
        assert_eq!(reasons(&p), [Obstacle::UsedInPlan]);
        p.length = Duration::minutes(90);
        assert_eq!(reasons(&p), [Obstacle::OutsideHours; 2]);
        p.length = Duration::hours(1);
        p.bookings.push(booking(99, 1, 9, 10));
        p.bookings.push(booking(99, 2, 9, 10));
        assert_eq!(reasons(&p), [Obstacle::CandidateBooked; 2]);
        p.bookings.push(booking(10, 99, 9, 10));
        assert_eq!(reasons(&p), [Obstacle::AssessorBooked; 2]);
    }

    #[test]
    fn kept_sessions_stay_and_the_rest_is_planned_around_them() {
        let p = planner(
            vec![need(1, "french"), need(2, "french")],
            vec![assessor(10, &["french"], 9, 17)],
        );
        let kept = Session {
            need: 1,
            assessor: 0,
            starts_at: at(9, 30),
        };
        let Arrangement { plan, blocked } = p.arrange(&[kept]);
        assert!(blocked.is_empty());
        assert_eq!(placed(&plan), [(0, 0, at(10, 30)), (1, 0, at(9, 30))]);
    }
}
