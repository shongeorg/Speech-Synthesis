<template>
  <div class="site">
    <a class="skip-link" href="#content">Skip to content</a>

    <header class="site-header">
      <div class="site-header__inner">
        <NuxtLink to="/" class="brand" aria-label="Speech Library home">
          <svg
            class="brand__icon"
            viewBox="0 0 24 24"
            width="24"
            height="24"
            aria-hidden="true"
          >
            <path
              fill="currentColor"
              d="M4 4.5A2.5 2.5 0 0 1 6.5 2H20a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H6.5A2.5 2.5 0 0 0 4 22.5V4.5Zm2.5-.5A.5.5 0 0 0 6 4.5v12.55c.16-.03.33-.05.5-.05H19V4H6.5Z"
            />
            <path
              fill="currentColor"
              d="M8 7h8v1.6H8V7Zm0 3.4h6v1.6H8V10.4Z"
            />
          </svg>
          <span>Speech Library</span>
        </NuxtLink>

        <nav class="site-nav" aria-label="Main">
          <NuxtLink to="/" class="site-nav__link">My books</NuxtLink>
          <NuxtLink to="/search" class="site-nav__link">Search</NuxtLink>
        </nav>
      </div>
    </header>

    <main id="content" class="site-main">
      <slot />
    </main>

    <footer class="site-footer">
      <p>Books are fetched from Flibusta. For personal use.</p>
    </footer>
  </div>
</template>
