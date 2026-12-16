let cityCatalogRequest;

function loadCityCatalog() {
  cityCatalogRequest ||= fetch("/census-cities.json")
    .then((response) => {
      if (!response.ok) throw new Error("Could not load the city list.");
      return response.json();
    })
    .then(createCityCatalog)
    .catch((error) => {
      cityCatalogRequest = null;
      throw error;
    });
  return cityCatalogRequest;
}

function createCityPicker(input, onSelect) {
  const list = document.getElementById(input.getAttribute("aria-controls"));
  const status = input.parentElement.querySelector(".city-status");
  let selected = null;
  let options = [];
  let active = -1;
  let revision = 0;

  function close() {
    revision += 1;
    list.hidden = true;
    list.replaceChildren();
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
    status.textContent = "";
    options = [];
    active = -1;
  }

  function setValue(value, city = null) {
    selected = city;
    input.value = value;
    input.setCustomValidity("");
    close();
  }

  function select(city) {
    setValue(city.name, city);
    onSelect?.();
  }

  function activate(index) {
    if (active >= 0) list.children[active].setAttribute("aria-selected", "false");
    active = index;
    const option = list.children[active];
    option.setAttribute("aria-selected", "true");
    input.setAttribute("aria-activedescendant", option.id);
    option.scrollIntoView({ block: "nearest" });
  }

  async function show(initialIndex) {
    close();
    const attempt = revision;
    const query = input.value;
    if (query.trim().length < 2) return;
    try {
      const catalog = await loadCityCatalog();
      if (attempt !== revision || document.activeElement !== input || input.value !== query) return;
      options = catalog.suggest(query);
      if (options.length === 0) {
        status.textContent = "No matching places in the lower 48 states or D.C.";
        return;
      }
      const items = options.map((city, index) => {
        const option = document.createElement("li");
        option.id = `${list.id}-${index}`;
        option.dataset.index = index;
        option.setAttribute("role", "option");
        option.setAttribute("aria-selected", "false");
        option.textContent = city.name;
        if (city.detail) {
          const detail = document.createElement("small");
          detail.textContent = city.detail;
          option.append(detail);
        }
        return option;
      });
      list.replaceChildren(...items);
      list.hidden = false;
      input.setAttribute("aria-expanded", "true");
      if (initialIndex != null) activate(initialIndex < 0 ? options.length - 1 : initialIndex);
    } catch {
      if (attempt === revision && document.activeElement === input) {
        status.textContent = "City list unavailable. Try again.";
      }
    }
  }

  input.addEventListener("input", (event) => {
    selected = null;
    input.setCustomValidity("");
    if (!event.isComposing) show();
  });
  input.addEventListener("compositionend", () => show());
  input.addEventListener("blur", close);
  input.addEventListener("keydown", (event) => {
    if (event.isComposing) return;
    const { key } = event;
    if (key === "ArrowDown" || key === "ArrowUp") {
      event.preventDefault();
      const direction = key === "ArrowDown" ? 1 : -1;
      if (list.hidden) show(direction === 1 ? 0 : -1);
      else if (active === -1) activate(direction === 1 ? 0 : options.length - 1);
      else activate((active + direction + options.length) % options.length);
    } else if (key === "Enter" && !list.hidden && active >= 0) {
      event.preventDefault();
      select(options[active]);
    } else if (key === "Escape" && (!list.hidden || status.textContent)) {
      event.preventDefault();
      close();
    }
  });
  list.addEventListener("mousedown", (event) => event.preventDefault());
  list.addEventListener("click", (event) => {
    const option = event.target.closest("[data-index]");
    if (option) select(options[Number(option.dataset.index)]);
  });

  return {
    close,
    getValue() {
      return [input.value, selected?.name === input.value ? selected : null];
    },
    setValue,
    resolve(catalog) {
      if (selected && input.value === selected.name) return selected;
      const matches = catalog.exact(input.value);
      if (matches.length === 1) return matches[0];
      input.setCustomValidity(matches.length > 1
        ? "Select a city from the suggestions."
        : "Enter a city in the lower 48 states or D.C.");
      input.reportValidity();
      input.focus();
      show();
      return null;
    }
  };
}
