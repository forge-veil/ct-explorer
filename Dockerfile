FROM --platform=$BUILDPLATFORM golang:1.27.5 AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download && go mod verify
COPY *.go ./
COPY internal/ ./internal/
COPY web/*.go web/*.html web/ct*.js web/ct.css web/ct-mark.svg ./web/
ARG TARGETARCH
RUN CGO_ENABLED=0 GOOS=linux GOARCH=$TARGETARCH go build \
    -mod=readonly -trimpath -buildvcs=false -ldflags="-s -w" -o /ct-explorer .

FROM scratch
COPY --from=build /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/ca-certificates.crt
COPY --from=build /ct-explorer /ct-explorer
COPY licenses/*.txt /licenses/
USER 65532:65532
EXPOSE 8080
ENTRYPOINT ["/ct-explorer", "-listen=0.0.0.0:8080"]
CMD ["-ct-depth=0"]
