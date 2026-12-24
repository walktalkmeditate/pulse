use crossterm::event::{KeyCode, KeyEvent, KeyModifiers};
use pulse::note::{MAX_NOTE_CHARS, NoteEditor, NoteStatus};

fn key(code: KeyCode) -> KeyEvent {
    KeyEvent::new(code, KeyModifiers::NONE)
}

fn type_text(editor: &mut NoteEditor, text: &str) {
    for c in text.chars() {
        assert_eq!(editor.apply(&key(KeyCode::Char(c))), NoteStatus::Editing);
    }
}

#[test]
fn enter_returns_what_was_typed() {
    let mut editor = NoteEditor::default();
    type_text(&mut editor, "calm 🙏");
    assert_eq!(
        editor.apply(&key(KeyCode::Enter)),
        NoteStatus::Done(Some("calm 🙏".into()))
    );
}

#[test]
fn backspace_removes_the_last_character() {
    let mut editor = NoteEditor::default();
    type_text(&mut editor, "calmm");
    editor.apply(&key(KeyCode::Backspace));
    assert_eq!(editor.text(), "calm");
}

#[test]
fn a_blank_note_is_no_note() {
    let mut editor = NoteEditor::default();
    type_text(&mut editor, "   ");
    assert_eq!(editor.apply(&key(KeyCode::Enter)), NoteStatus::Done(None));
}

#[test]
fn escape_and_ctrl_c_skip_the_note() {
    let mut editor = NoteEditor::default();
    type_text(&mut editor, "abc");
    assert_eq!(editor.apply(&key(KeyCode::Esc)), NoteStatus::Done(None));
    let mut editor = NoteEditor::default();
    assert_eq!(
        editor.apply(&KeyEvent::new(KeyCode::Char('c'), KeyModifiers::CONTROL)),
        NoteStatus::Done(None)
    );
}

#[test]
fn the_note_stops_growing_at_the_limit() {
    let mut editor = NoteEditor::default();
    type_text(&mut editor, &"é".repeat(MAX_NOTE_CHARS + 5));
    assert_eq!(editor.text().chars().count(), MAX_NOTE_CHARS);
}

#[test]
fn spaces_around_the_note_are_left_off() {
    let mut editor = NoteEditor::default();
    type_text(&mut editor, "  calm  ");
    assert_eq!(
        editor.apply(&key(KeyCode::Enter)),
        NoteStatus::Done(Some("calm".into()))
    );
}
