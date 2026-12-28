# Strata as one container: the server, the web app and the cases that ship with it.
# Built on GitHub from files that passed the checks (see .github/workflows/release.yml). Nothing is compiled here.
FROM ubuntu:24.04
RUN useradd --uid 10001 --no-create-home strata && mkdir /data && chown strata /data
COPY bin/strata-server /usr/local/bin/strata-server
COPY dist /app/dist
COPY cases /app/cases
ENV STRATA_ADDR=0.0.0.0:8080 STRATA_DIST=/app/dist STRATA_CASES=/app/cases STRATA_FILES=/data STRATA_BEHIND_PROXY=1
USER strata
EXPOSE 8080
HEALTHCHECK --interval=20s --timeout=5s --start-period=40s --retries=4 CMD ["strata-server", "check"]
ENTRYPOINT ["strata-server"]
