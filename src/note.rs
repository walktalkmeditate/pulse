use crossterm::event::{KeyCode, KeyEvent, KeyModifiers};

pub const MAX_NOTE_CHARS: usize = 280;

#[derive(Debug, Default)]
pub struct NoteEditor {
    text: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum NoteStatus {
    Editing,
    Done(Option<String>),
}

impl NoteEditor {
    pub fn text(&self) -> &str {
        &self.text
    }

    pub fn apply(&mut self, key: &KeyEvent) -> NoteStatus {
        match key.code {
            KeyCode::Enter => {
                NoteStatus::Done(Some(self.text.trim().to_string()).filter(|t| !t.is_empty()))
            }
            KeyCode::Esc => NoteStatus::Done(None),
            KeyCode::Char('c') if key.modifiers.contains(KeyModifiers::CONTROL) => {
                NoteStatus::Done(None)
            }
            KeyCode::Backspace => {
                self.text.pop();
                NoteStatus::Editing
            }
            KeyCode::Char(c) => {
                if self.text.chars().count() < MAX_NOTE_CHARS {
                    self.text.push(c);
                }
                NoteStatus::Editing
            }
            _ => NoteStatus::Editing,
        }
    }
}
