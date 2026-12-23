import { calculateStandings } from "./standings.mjs";

const state = {
  client: null,
  session: null,
  profile: null,
  isAdmin: false,
  clubs: [],
  events: [],
  profiles: [],
  memberships: [],
  registrations: [],
  matches: []
};

const $ = (selector) => document.querySelector(selector);
const byId = (id) => document.getElementById(id);

function makeElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function setNotice(message, kind = "info") {
  const notice = byId("app-message");
  notice.className = `notice notice-${kind}`;
  notice.textContent = message;
  notice.hidden = !message;
}

function showError(error, prefix = "Something went wrong") {
  console.error(prefix, error);
  setNotice(`${prefix}: ${error?.message || "Please try again."}`, "error");
}

function getClient() {
  if (!state.client) {
    setNotice("Connect a Supabase project first. See the setup instructions in README.", "error");
    throw new Error("Supabase is not configured.");
  }
  return state.client;
}

function setFormBusy(form, busy) {
  for (const control of form.querySelectorAll("button, input, select, textarea")) {
    if (busy) {
      control.dataset.wasDisabled = String(control.disabled);
      control.disabled = true;
    } else {
      control.disabled = control.dataset.wasDisabled === "true";
      delete control.dataset.wasDisabled;
    }
  }
}

async function submitForm(form, handler) {
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    setNotice("");
    setFormBusy(form, true);
    try {
      await handler(new FormData(form));
    } catch (error) {
      showError(error);
    } finally {
      setFormBusy(form, false);
    }
  });
}

function formValue(formData, name) {
  return String(formData.get(name) || "").trim();
}

function unwrap(result) {
  if (result.error) throw result.error;
  return result.data;
}

function profileName(userId) {
  return state.profiles.find((profile) => profile.id === userId)?.display_name || "Player";
}

function formatDate(value) {
  if (!value) return "Date to be announced";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date to be announced";
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short"
  }).format(date);
}

function statusTag(status) {
  const labels = {
    upcoming: "Upcoming",
    in_progress: "In progress",
    completed: "Completed",
    cancelled: "Cancelled",
    pending: "Pending",
    approved: "Approved",
    rejected: "Not approved"
  };
  return makeElement("span", `tag tag-${status}`, labels[status] || status);
}

function renderAccount() {
  const signedIn = Boolean(state.session);
  byId("auth-card").hidden = signedIn;
  byId("profile-card").hidden = !signedIn;
  byId("signed-in-summary").hidden = !signedIn;
  byId("signed-in-email").textContent = state.session?.user?.email || "";
  byId("admin").hidden = !state.isAdmin;

  if (signedIn && state.profile) {
    byId("profile-form").elements.display_name.value = state.profile.display_name || "";
  }
}

function renderClubs() {
  const list = byId("clubs-list");
  list.replaceChildren();
  byId("club-count").textContent = `${state.clubs.length} ${state.clubs.length === 1 ? "club" : "clubs"}`;
  byId("clubs-empty").hidden = state.clubs.length !== 0;

  for (const club of state.clubs) {
    const card = makeElement("article", "data-card");
    card.append(makeElement("span", "card-icon", "♞"));
    card.append(makeElement("h3", "", club.name));
    if (club.location) card.append(makeElement("span", "tag", club.location));
    card.append(makeElement("p", "", club.description || "A local chess community. Contact the club admin for details."));

    const membership = state.memberships.find((item) =>
      item.club_id === club.id && item.user_id === state.session?.user?.id
    );
    if (membership) {
      const stateLabel = membership.status === "pending"
        ? "Membership request pending"
        : membership.status === "approved" ? "You are a member" : "Request was not approved";
      card.append(statusTag(membership.status));
      const actions = makeElement("div", "card-actions");
      if (membership.status === "rejected") {
        const retry = makeElement("button", "button button-secondary button-small", "Request again");
        retry.type = "button";
        retry.addEventListener("click", () => void runAction(async () => {
          unwrap(await getClient().from("memberships")
            .update({ status: "pending" })
            .eq("id", membership.id)
            .eq("status", "rejected"));
          setNotice("Membership request sent.", "success");
          await refreshData();
        }));
        actions.append(retry);
      } else {
        actions.append(makeElement("span", "small muted", stateLabel));
      }
      card.append(actions);
    } else {
      const actions = makeElement("div", "card-actions");
      const request = makeElement(
        "button",
        "button button-secondary button-small",
        state.session ? "Request to join" : "Sign in to request"
      );
      request.type = "button";
      request.addEventListener("click", () => {
        if (!state.session) {
          location.hash = "#account";
          setNotice("Sign in or create an account to request club membership.");
          return;
        }
        void runAction(async () => {
          unwrap(await getClient().from("memberships").insert({
            club_id: club.id,
            user_id: state.session.user.id,
            status: "pending"
          }));
          setNotice("Membership request sent.", "success");
          await refreshData();
        });
      });
      actions.append(request);
      card.append(actions);
    }
    list.append(card);
  }
}

function renderEvents() {
  const list = byId("events-list");
  list.replaceChildren();
  byId("event-count").textContent = `${state.events.length} ${state.events.length === 1 ? "event" : "events"}`;
  byId("events-empty").hidden = state.events.length !== 0;
  const now = Date.now();

  for (const event of state.events) {
    const card = makeElement("article", "data-card");
    card.append(makeElement("span", "card-icon", "🏆"));
    card.append(makeElement("h3", "", event.name));
    card.append(makeElement("p", "", event.description || "Join the community for a tournament."));

    const meta = makeElement("div", "card-meta");
    meta.append(statusTag(event.status));
    if (event.format) meta.append(makeElement("span", "tag", event.format));
    card.append(meta);
    card.append(makeElement("p", "small muted", `Starts: ${formatDate(event.starts_at)}`));
    if (event.location) card.append(makeElement("p", "small muted", `Venue: ${event.location}`));
    card.append(makeElement("p", "small muted", `Registration closes: ${formatDate(event.registration_deadline)}`));

    const registration = state.registrations.find((item) =>
      item.event_id === event.id && item.player_id === state.session?.user?.id
    );
    const actions = makeElement("div", "card-actions");
    if (registration) {
      const cancel = makeElement("button", "button button-secondary button-small", "Cancel registration");
      cancel.type = "button";
      cancel.addEventListener("click", () => void runAction(async () => {
        unwrap(await getClient().from("registrations").delete().eq("id", registration.id));
        setNotice("Tournament registration cancelled.", "success");
        await refreshData();
      }));
      const closed = event.status !== "upcoming" || new Date(event.registration_deadline).getTime() < now;
      cancel.disabled = closed;
      actions.append(cancel);
    } else {
      const canRegister = event.status === "upcoming" &&
        new Date(event.registration_deadline).getTime() >= now;
      const register = makeElement(
        "button",
        "button button-secondary button-small",
        canRegister ? (state.session ? "Register" : "Sign in to register") : "Registration closed"
      );
      register.type = "button";
      register.disabled = !canRegister;
      register.addEventListener("click", () => {
        if (!state.session) {
          location.hash = "#account";
          setNotice("Sign in or create an account to register for events.");
          return;
        }
        void runAction(async () => {
          unwrap(await getClient().from("registrations").insert({
            event_id: event.id,
            player_id: state.session.user.id
          }));
          setNotice("You are registered for this tournament.", "success");
          await refreshData();
        });
      });
      actions.append(register);
    }

    if (state.isAdmin) {
      const status = document.createElement("select");
      status.className = "status-select";
      status.setAttribute("aria-label", `Change status for ${event.name}`);
      for (const value of ["upcoming", "in_progress", "completed", "cancelled"]) {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = value.replace("_", " ");
        option.selected = event.status === value;
        status.append(option);
      }
      status.addEventListener("change", () => void runAction(async () => {
        unwrap(await getClient().from("events").update({ status: status.value }).eq("id", event.id));
        setNotice("Event status updated.", "success");
        await refreshData();
      }));
      actions.append(status);
    }
    card.append(actions);
    list.append(card);
  }
  updateEventSelects();
}

function updateEventSelects() {
  const standingsSelect = byId("standings-event");
  const resultSelect = byId("result-event-select");
  const selectedStandings = standingsSelect.value;
  const selectedResult = resultSelect.value;

  standingsSelect.replaceChildren();
  resultSelect.replaceChildren();
  for (const event of state.events) {
    const standingsOption = document.createElement("option");
    standingsOption.value = event.id;
    standingsOption.textContent = event.name;
    standingsSelect.append(standingsOption);

    const resultOption = document.createElement("option");
    resultOption.value = event.id;
    resultOption.textContent = event.name;
    resultSelect.append(resultOption);
  }

  if (state.events.length === 0) {
    standingsSelect.append(new Option("No tournaments yet", ""));
    resultSelect.append(new Option("No tournaments yet", ""));
    byId("standings-body").replaceChildren();
    byId("standings-empty").hidden = false;
    byId("result-form").querySelectorAll("select, button").forEach((item) => { item.disabled = true; });
  } else {
    standingsSelect.value = state.events.some((event) => event.id === selectedStandings)
      ? selectedStandings : state.events[0].id;
    resultSelect.value = state.events.some((event) => event.id === selectedResult)
      ? selectedResult : state.events[0].id;
    byId("result-form").querySelectorAll("select, button").forEach((item) => { item.disabled = false; });
  }
  renderStandings();
  renderRecordedResults();
}

function renderStandings() {
  const eventId = byId("standings-event").value;
  const body = byId("standings-body");
  body.replaceChildren();
  if (!eventId) {
    byId("standings-empty").hidden = false;
    return;
  }
  const registrations = state.registrations.filter((item) => item.event_id === eventId);
  const matches = state.matches.filter((item) => item.event_id === eventId);
  const profiles = new Map(state.profiles.map((profile) => [profile.id, profile.display_name]));
  const standings = calculateStandings(matches, profiles, registrations);
  byId("standings-empty").hidden = standings.length !== 0;

  standings.forEach((standing, index) => {
    const row = document.createElement("tr");
    const values = [
      String(index + 1),
      standing.displayName,
      String(standing.played),
      String(standing.wins),
      String(standing.draws),
      String(standing.losses)
    ];
    for (const value of values) row.append(makeElement("td", "", value));
    row.append(makeElement("td", "points-cell", String(standing.points)));
    body.append(row);
  });
}

function renderMembershipRequests() {
  const list = byId("membership-requests");
  list.replaceChildren();
  const requests = state.memberships.filter((item) => item.status === "pending");
  byId("requests-empty").hidden = requests.length !== 0;

  for (const request of requests) {
    const club = state.clubs.find((item) => item.id === request.club_id);
    const row = makeElement("div", "request-row");
    const info = makeElement("div", "request-info");
    info.append(makeElement("strong", "", profileName(request.user_id)));
    info.append(makeElement("span", "", club?.name || "Club"));
    row.append(info);

    const actions = makeElement("div", "button-row");
    for (const [status, label] of [["approved", "Approve"], ["rejected", "Decline"]]) {
      const button = makeElement(
        "button",
        `button button-small ${status === "approved" ? "button-primary" : "button-danger"}`,
        label
      );
      button.type = "button";
      button.addEventListener("click", () => void runAction(async () => {
        unwrap(await getClient().from("memberships").update({ status }).eq("id", request.id));
        setNotice(`Membership request ${status}.`, "success");
        await refreshData();
      }));
      actions.append(button);
    }
    row.append(actions);
    list.append(row);
  }
}

function renderRecordedResults() {
  const list = byId("recorded-results");
  list.replaceChildren();
  const eventId = byId("result-event-select").value;
  const matches = state.matches
    .filter((match) => match.event_id === eventId)
    .sort((a, b) => a.round_number - b.round_number);
  byId("results-empty").hidden = matches.length !== 0;

  for (const match of matches) {
    const row = makeElement("div", "recorded-result");
    const description = makeElement(
      "p",
      "",
      `Round ${match.round_number}: ${profileName(match.white_player)} vs ${profileName(match.black_player)}`
    );
    const result = document.createElement("select");
    result.setAttribute("aria-label", `Result for round ${match.round_number}`);
    for (const [value, label] of [
      ["white_win", "White wins"],
      ["draw", "Draw"],
      ["black_win", "Black wins"]
    ]) {
      const option = new Option(label, value);
      option.selected = match.result === value;
      result.append(option);
    }
    const save = makeElement("button", "button button-secondary button-small", "Update result");
    save.type = "button";
    save.addEventListener("click", () => void runAction(async () => {
      unwrap(await getClient().from("matches")
        .update({ result: result.value })
        .eq("id", match.id));
      setNotice("Result updated and standings recalculated.", "success");
      await refreshData();
    }));
    row.append(description, result, save);
    list.append(row);
  }
}

async function loadSupabaseSdk() {
  if (window.supabase?.createClient) return;
  await new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2";
    script.async = true;
    script.onload = resolve;
    script.onerror = () => reject(new Error("The Supabase client could not load. Check your connection or CDN access."));
    document.head.append(script);
  });
  if (!window.supabase?.createClient) {
    throw new Error("The Supabase client loaded without its createClient function.");
  }
}

async function refreshResultPlayers() {
  const eventId = byId("result-event-select").value;
  const whiteSelect = byId("result-white-select");
  const blackSelect = byId("result-black-select");
  const submitButton = byId("result-form").querySelector('button[type="submit"]');
  whiteSelect.replaceChildren();
  blackSelect.replaceChildren();
  if (!eventId) {
    submitButton.disabled = true;
    return;
  }

  const registrations = unwrap(await getClient().from("registrations")
    .select("player_id")
    .eq("event_id", eventId)
    .order("registered_at"));
  const ids = [...new Set(registrations.map((item) => item.player_id))];
  if (ids.length === 0) {
    whiteSelect.append(new Option("No registered players", ""));
    blackSelect.append(new Option("No registered players", ""));
    whiteSelect.disabled = true;
    blackSelect.disabled = true;
    submitButton.disabled = true;
    return;
  }
  whiteSelect.disabled = false;
  blackSelect.disabled = false;
  submitButton.disabled = ids.length < 2;
  const names = new Map(state.profiles.map((profile) => [profile.id, profile.display_name]));
  for (const id of ids) {
    const optionText = names.get(id) || "Player";
    whiteSelect.append(new Option(optionText, id));
    blackSelect.append(new Option(optionText, id));
  }
  if (ids.length < 2) {
    blackSelect.disabled = true;
    setNotice("At least two registered players are needed before entering a result.");
  }
}

async function refreshData() {
  if (!state.client) return;
  const [clubs, events, profiles, registrations, matches] = await Promise.all([
    state.client.from("clubs").select("id,name,description,location").order("name"),
    state.client.from("events").select("id,name,description,format,location,starts_at,registration_deadline,status").order("starts_at"),
    state.client.from("profiles").select("id,display_name").order("display_name"),
    state.client.from("registrations").select("id,event_id,player_id,registered_at").order("registered_at"),
    state.client.from("matches").select("id,event_id,round_number,white_player,black_player,result")
  ]);
  state.clubs = unwrap(clubs) || [];
  state.events = unwrap(events) || [];
  state.profiles = unwrap(profiles) || [];
  state.registrations = unwrap(registrations) || [];
  state.matches = unwrap(matches) || [];

  if (state.session) {
    const [profile, admin, memberships] = await Promise.all([
      state.client.from("profiles").select("id,display_name").eq("id", state.session.user.id).maybeSingle(),
      state.client.from("admins").select("user_id").eq("user_id", state.session.user.id).maybeSingle(),
      state.client.from("memberships").select("id,club_id,user_id,status").order("created_at", { ascending: false })
    ]);
    state.profile = unwrap(profile);
    state.isAdmin = Boolean(unwrap(admin));
    state.memberships = unwrap(memberships) || [];
  } else {
    state.profile = null;
    state.isAdmin = false;
    state.memberships = [];
  }

  renderAccount();
  renderClubs();
  renderEvents();
  renderMembershipRequests();
  await refreshResultPlayers();
}

async function runAction(action) {
  setNotice("");
  try {
    await action();
  } catch (error) {
    showError(error);
  }
}

function setAuthMode(mode) {
  const signingIn = mode === "sign-in";
  byId("sign-in-form").hidden = !signingIn;
  byId("sign-up-form").hidden = signingIn;
  byId("show-sign-in").classList.toggle("active", signingIn);
  byId("show-sign-up").classList.toggle("active", !signingIn);
  byId("show-sign-in").setAttribute("aria-selected", String(signingIn));
  byId("show-sign-up").setAttribute("aria-selected", String(!signingIn));
}

function wireForms() {
  byId("show-sign-in").addEventListener("click", () => setAuthMode("sign-in"));
  byId("show-sign-up").addEventListener("click", () => setAuthMode("sign-up"));
  byId("year").textContent = String(new Date().getFullYear());
  byId("standings-event").addEventListener("change", renderStandings);
  byId("result-event-select").addEventListener("change", () => {
    renderRecordedResults();
    void refreshResultPlayers().catch(showError);
  });

  void submitForm(byId("sign-in-form"), async (data) => {
    const { error } = await getClient().auth.signInWithPassword({
      email: formValue(data, "email"),
      password: formValue(data, "password")
    });
    if (error) throw error;
    setNotice("Signed in successfully.", "success");
    await refreshData();
  });

  void submitForm(byId("sign-up-form"), async (data) => {
    const { data: response, error } = await getClient().auth.signUp({
      email: formValue(data, "email"),
      password: formValue(data, "password"),
      options: {
        data: { display_name: formValue(data, "display_name") },
        emailRedirectTo: `${location.origin}${location.pathname}`
      }
    });
    if (error) throw error;
    if (response.session) {
      setNotice("Account created. Welcome to Simba Chess!", "success");
      await refreshData();
    } else {
      setNotice("Account created. Check your email to confirm it, then sign in.", "success");
    }
  });

  byId("sign-out-button").addEventListener("click", () => void runAction(async () => {
    unwrap(await getClient().auth.signOut());
    state.session = null;
    await refreshData();
    setNotice("You have signed out.", "success");
  }));

  void submitForm(byId("profile-form"), async (data) => {
    const displayName = formValue(data, "display_name");
    if (!displayName) throw new Error("Enter a display name.");
    unwrap(await getClient().from("profiles")
      .update({ display_name: displayName })
      .eq("id", state.session.user.id));
    setNotice("Profile saved.", "success");
    await refreshData();
  });

  void submitForm(byId("create-club-form"), async (data) => {
    unwrap(await getClient().from("clubs").insert({
      name: formValue(data, "name"),
      location: formValue(data, "location") || null,
      description: formValue(data, "description") || null,
      created_by: state.session.user.id
    }));
    byId("create-club-form").reset();
    setNotice("Club created.", "success");
    await refreshData();
  });

  void submitForm(byId("create-event-form"), async (data) => {
    const startsAt = new Date(formValue(data, "starts_at"));
    const deadline = new Date(formValue(data, "registration_deadline"));
    if (Number.isNaN(startsAt.getTime()) || Number.isNaN(deadline.getTime())) {
      throw new Error("Enter a valid event start time and registration deadline.");
    }
    if (deadline > startsAt) throw new Error("Registration must close before the event starts.");
    unwrap(await getClient().from("events").insert({
      name: formValue(data, "name"),
      format: formValue(data, "format"),
      location: formValue(data, "location") || null,
      description: formValue(data, "description") || null,
      starts_at: startsAt.toISOString(),
      registration_deadline: deadline.toISOString(),
      status: "upcoming",
      created_by: state.session.user.id
    }));
    byId("create-event-form").reset();
    setNotice("Event announced.", "success");
    await refreshData();
  });

  void submitForm(byId("result-form"), async (data) => {
    const whitePlayer = formValue(data, "white_player");
    const blackPlayer = formValue(data, "black_player");
    if (!whitePlayer || !blackPlayer) throw new Error("Choose two registered players.");
    if (whitePlayer === blackPlayer) throw new Error("A player cannot play against themselves.");
    unwrap(await getClient().from("matches").insert({
      event_id: formValue(data, "event_id"),
      round_number: Number(formValue(data, "round_number")),
      white_player: whitePlayer,
      black_player: blackPlayer,
      result: formValue(data, "result"),
      entered_by: state.session.user.id
    }));
    setNotice("Result saved and standings updated.", "success");
    await refreshData();
  });
}

async function start() {
  wireForms();
  const config = window.SIMBA_CONFIG || {};
  const configured = Boolean(config.supabaseUrl && config.supabaseAnonKey);

  if (!configured) {
    byId("setup-banner").hidden = false;
    byId("club-count").textContent = "0 clubs";
    byId("event-count").textContent = "0 events";
    byId("clubs-empty").hidden = false;
    byId("events-empty").hidden = false;
    byId("standings-empty").hidden = false;
    return;
  }
  try {
    await loadSupabaseSdk();
    state.client = window.supabase.createClient(config.supabaseUrl, config.supabaseAnonKey);
    const { data, error } = await state.client.auth.getSession();
    if (error) throw error;
    state.session = data.session;
    state.client.auth.onAuthStateChange((_event, session) => {
      state.session = session;
      window.setTimeout(() => {
        void refreshData().catch((error) => showError(error, "Could not load project data"));
      }, 0);
    });
    await refreshData();
  } catch (error) {
    showError(error, "Could not connect to Supabase");
  }
}

void start();
