# atl-edge. Build context: the root of the repository (the tests read ../test-vectors).
#   docker build -f edge/Dockerfile -t atl-edge .
FROM golang:1.23-alpine AS build
WORKDIR /src
COPY edge/ ./edge/
COPY test-vectors/ ./test-vectors/
WORKDIR /src/edge
# The tests run at build time: an image that fails them is not produced.
RUN CGO_ENABLED=0 go vet ./... && CGO_ENABLED=0 go test -count=1 ./... \
 && CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/atl-edge ./cmd/atl-edge

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /out/atl-edge /atl-edge
EXPOSE 8080
ENTRYPOINT ["/atl-edge"]
