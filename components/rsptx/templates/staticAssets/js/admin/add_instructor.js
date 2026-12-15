/* Manage instructors/TAs (admin/instructor/add_instructor.html) */

let selectedInstructorId = null;
let selectedStudentId = null;
let allStudents = [];

// From /staticAssets/js/match_announcer.js, loaded before this file.
const announceStudentMatches = createMatchAnnouncer(
    "student-search-status",
    "student"
);

// #instructor-list is a <select size> list box (it was a <ul> whose items
// only responded to mouse clicks), so it works with the keyboard.
async function loadInstructors() {
    const res = await fetch("/admin/instructor/current_instructors");
    const data = await res.json();
    const list = document.getElementById("instructor-list");
    list.innerHTML = "";
    data.instructors.forEach((inst) => {
        const opt = document.createElement("option");
        opt.value = inst.id;
        opt.textContent = `${inst.first_name} ${inst.last_name} (${inst.username})`;
        list.appendChild(opt);
    });
    document.getElementById("remove-instructor-btn").disabled = true;
    selectedInstructorId = null;
}

document.getElementById("instructor-list").addEventListener("change", function () {
    selectedInstructorId = this.value;
    document.getElementById("remove-instructor-btn").disabled = !selectedInstructorId;
});

async function loadStudents() {
    const res = await fetch("/admin/instructor/available_students");
    const data = await res.json();
    allStudents = data.students;
    renderStudentList("");
}

function renderStudentList(filter) {
    const select = document.getElementById("student-list");
    select.innerHTML = "";
    const matches = allStudents.filter((s) => {
        const name = `${s.first_name} ${s.last_name} ${s.username}`.toLowerCase();
        return name.includes(filter.toLowerCase());
    });
    matches.forEach((s) => {
        const opt = document.createElement("option");
        opt.value = s.id;
        opt.textContent = `${s.first_name} ${s.last_name} (${s.username})`;
        select.appendChild(opt);
    });
    document.getElementById("add-instructor-btn").disabled = true;
    selectedStudentId = null;
    return matches.length;
}

document.getElementById("student-search").addEventListener("input", function () {
    const count = renderStudentList(this.value);
    announceStudentMatches(this.value.trim() !== "", count);
});

document.getElementById("student-list").addEventListener("change", function () {
    selectedStudentId = this.value;
    document.getElementById("add-instructor-btn").disabled = !selectedStudentId;
});

document.getElementById("add-instructor-btn").onclick = async function () {
    if (!selectedStudentId) return;
    const data = await postJSON("/admin/instructor/add_instructor_user", {
        user_id: selectedStudentId,
    });
    if (data.success) {
        await loadInstructors();
        await loadStudents();
    } else {
        alert(data.message || "Failed to add instructor");
    }
};

document.getElementById("remove-instructor-btn").onclick = async function () {
    if (!selectedInstructorId) return;
    const data = await postJSON("/admin/instructor/remove_ta", {
        instructor_id: selectedInstructorId,
    });
    if (data.success) {
        await loadInstructors();
        await loadStudents();
    } else {
        alert(data.message || "Failed to remove instructor");
    }
};

// Initial load
loadInstructors();
loadStudents();
