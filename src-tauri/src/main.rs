// The desktop entry point. All behaviour lives in the library so the same code can be
// driven by tests and by the binary.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    raven_workbench_lib::run()
}
