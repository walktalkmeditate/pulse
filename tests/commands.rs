use pulse::commands::{Recovery, parse_choice, parse_recovery, parse_yes, recovery_prompt};

#[test]
fn recovery_defaults_to_recovering() {
    assert_eq!(parse_recovery(""), Recovery::Recover);
    assert_eq!(parse_recovery("Y"), Recovery::Recover);
    assert_eq!(parse_recovery("d"), Recovery::Discard);
    assert_eq!(parse_recovery("later"), Recovery::Later);
}

#[test]
fn choices_are_one_based_and_bounded() {
    assert_eq!(parse_choice("2", 3), Some(1));
    assert_eq!(parse_choice(" 1 ", 3), Some(0));
    assert_eq!(parse_choice("0", 3), None);
    assert_eq!(parse_choice("4", 3), None);
    assert_eq!(parse_choice("two", 3), None);
}

#[test]
fn yes_is_the_default() {
    assert!(parse_yes(""));
    assert!(parse_yes("yes"));
    assert!(!parse_yes("n"));
}

#[test]
fn the_recovery_prompt_names_the_sits_day_and_time_as_the_web_app_does() {
    assert_eq!(
        recovery_prompt("breath", "2026-12-23T14:04:39-06:00"),
        "found an unfinished breath sit from Wednesday 23 December, 2:04 pm. recover it? [Y]es / [d]iscard / [l]ater: "
    );
}
